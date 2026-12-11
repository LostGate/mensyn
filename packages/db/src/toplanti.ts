// Toplantı sayfası (2026-10-30): kullanıcıyı bekleyen her şey tek listede. Kaynaklar:
//  - ekip etkinliği: çalışan terminallerinde takılı izin istemi, soru kartı (AskUserQuestion) ve düz
//    metinle sorulup bekleyen soru (ayrıntı TeamEylem.bekleyen'de); koordinatör izin kartları
//  - sohbet kaydı: koordinatör oturumlarının cevap bekleyen soru kartları (her proje ayrı oturum)
//  - onay kartları: kararı bekleyenler
// Saf derleme (bekleyenleriDerle) web sayfası, kenar çubuğu rozeti ve bildirim için ortaktır.
import { inArray, sql } from "drizzle-orm";
import {
  CHAT_ITEM_LEGACY_KEYS,
  withNewKeys,
  PENDING_BACKUP,
  roleLabel,
  isClaudeLine,
  summaryClear,
  type ChatItem,
  type ChatQuestion,
} from "@workspace/shared";
import type { Db } from "./client";
import {
  getTeamActivity,
  type CoordinatorPermission,
  type TeamActivity,
  type TeamSurveyQuestion,
  type TeamPending,
  type TeamScreenSurvey,
} from "./queue";
import { approvalCards, projects, chatItems, type ApprovalCard } from "./schema";

/** Kararı kullanıcıdan bekleyen onay kartı durumları (koordinatorde/isleniyor beklemez). */
export const DECISION_PENDING_APPROVAL = ["bekliyor", "hata", "yeniden_onay"] as const;

export interface MeetingProject {
  slug: string;
  name: string;
  color: string | null;
  /** Ana checkout yolu (onay kartı ve git klasör adıyla eşlemek için). */
  repoPath: string;
}

interface Base {
  /** Kararlı anahtar (liste, bildirim tekrar etmesin). */
  anahtar: string;
  /** Beklemenin başladığı an (ISO). */
  time: string;
  /** Proje slug'ı; bilinmiyorsa null (genel). */
  project: string | null;
  /** Kim soruyor: çalışan rolü ya da "koordinator". */
  sender: { id: string; name: string };
  /** Listede ve bildirimde tek satır. */
  summary: string;
}

export type MeetingPending = Base &
  (
    | { kind: "izin"; role: string; istem: Extract<TeamPending, { kind: "izin" }> | null }
    | { kind: "anket"; role: string; questions: TeamSurveyQuestion[] }
    | { kind: "ekran-anket"; role: string; kart: TeamScreenSurvey }
    | { kind: "soru"; role: string; text: string | null }
    | { kind: "koordinator-anket"; ogeId: string; questions: ChatQuestion[] }
    | { kind: "koordinator-izin"; izinId: string; tool: string; detail: string | null }
    | {
        kind: "onay-karti";
        kartId: string;
        no: number;
        action: string;
        risk: number;
        status: string;
        description: string | null;
      }
  );

/** Tek satır, temiz özet (ham terminal metni girmez, @workspace/shared ozetTemizle); boşsa yedek. */
const single = (s: string | null | undefined, backup: string = PENDING_BACKUP.cevap) =>
  summaryClear(s) ?? backup;

/** Proje etiketi ("Workspace", "workspace", "sistem", "[robot-projesi]") → slug; bilinmiyorsa null. */
export function projectSlug(
  label: string | null | undefined,
  projects: readonly MeetingProject[],
): string | null {
  if (!label) return null;
  const e = label.trim().toLowerCase();
  const folder = (p: string) =>
    p
      .replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .at(-1)
      ?.toLowerCase() ?? "";
  return (
    projects.find((p) => p.slug === e || p.name.toLowerCase() === e || folder(p.repoPath) === e)
      ?.slug ?? null
  );
}

/** Düz metin sorunun tek satırı: soru işaretli son cümle, yoksa son dolu satır. */
export function questionSummary(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/[*_`#>]/g, "").trim())
    .filter((l) => summaryClear(l));
  const question = [...lines].reverse().find((l) => l.includes("?"));
  return single(question ?? lines.at(-1));
}

/**
 * Ekrandan ayrıştırılan "izin istemi" aslında Claude Code açılış afişi mi (ör. çalışanın terminalinde
 * araç çıktısı olarak görünen iç içe bir oturum, 2026-12-03 Luna). Gerçek istemin başlığı ve komutu
 * afiş satırı olmaz; böyle bir istem bekleyen sayılmaz, bildirim de gitmez.
 */
export function isPosterPrompt(prompt: { title: string; body: string[] }): boolean {
  return isClaudeLine(prompt.title) || isClaudeLine(prompt.body[0] ?? "");
}

const PERMISSION_TITLE: Record<string, string> = {
  "bash command": "Komut",
  "powershell command": "Komut",
  "edit file": "Dosya düzenleme",
  "create file": "Dosya oluşturma",
  "write file": "Dosya yazma",
  "read file": "Dosya okuma",
  "web fetch": "Web sayfası",
  fetch: "Web sayfası",
  "held message from another session": "Bekletilen mesaj",
};

/** İzin isteminin başlığı Türkçe (bilinmeyen başlık olduğu gibi). */
export function permissionTitle(title: string): string {
  return PERMISSION_TITLE[title.trim().toLowerCase()] ?? title.trim();
}

export interface BuildInput {
  ekip: TeamActivity | null;
  /** Cevap bekleyen koordinatör soru kartları (proje ile). */
  koordinatorSorulari: { project: string | null; oge: Extract<ChatItem, { kind: "soru" }> }[];
  kartlar: Pick<
    ApprovalCard,
    | "id"
    | "no"
    | "title"
    | "project"
    | "status"
    | "action"
    | "risk"
    | "role"
    | "createdAt"
    | "summary"
  >[];
  projeler: readonly MeetingProject[];
}

/** Bütün bekleyenler, en eski önce (en uzun bekleyen en üstte). */
export function pendingGather(g: BuildInput): MeetingPending[] {
  const out: MeetingPending[] = [];
  for (const [role, u] of Object.entries(g.ekip?.members ?? {})) {
    const e = u?.action;
    if (!u?.open || !e || role === "koordinator") continue;
    if (e.kind !== "onay" && e.kind !== "cevap") continue;
    // İşi koordinatör verdi: soru koordinatöre bildirim olarak gider, kullanıcıya kart açılmaz (2026-12-07).
    if (e.kind === "cevap" && e.routedTo) continue;
    const base = {
      time: e.time,
      project: projectSlug(u.task?.project, g.projeler),
      sender: { id: role, name: roleLabel(role) },
    };
    const b = e.pending;
    if (e.kind === "onay") {
      const prompt = b?.kind === "izin" ? b : null;
      if (prompt && isPosterPrompt(prompt)) continue;
      const command = summaryClear(prompt?.body[0]);
      const title = prompt ? summaryClear(permissionTitle(prompt.title)) : null;
      out.push({
        ...base,
        anahtar: `izin:${role}:${e.time}`,
        kind: "izin",
        role: role,
        istem: prompt,
        summary: single(
          title ? `${title}${command ? `: ${command}` : ""}` : command,
          PENDING_BACKUP.izin,
        ),
      });
    } else if (b?.kind === "ekran-anket") {
      out.push({
        ...base,
        anahtar: `anket:${role}:${e.time}`,
        kind: "ekran-anket",
        role: role,
        kart: b,
        summary: single(b.question?.text, PENDING_BACKUP.gozden),
      });
    } else if (b?.kind === "anket") {
      out.push({
        ...base,
        anahtar: `anket:${role}:${e.time}`,
        kind: "anket",
        role: role,
        questions: b.questions,
        summary: single(b.questions.map((s) => s.question).join(" · ")),
      });
    } else {
      const text = b?.kind === "soru" ? b.text : null;
      out.push({
        ...base,
        anahtar: `soru:${role}:${e.time}`,
        kind: "soru",
        role: role,
        text: text,
        summary: text ? questionSummary(text) : PENDING_BACKUP.cevap,
      });
    }
  }
  const coordinator = { id: "koordinator", name: roleLabel("koordinator") };
  for (const permission of g.ekip?.coordinatorPermissions ?? ([] as CoordinatorPermission[])) {
    out.push({
      anahtar: `kizin:${permission.id}`,
      time: permission.time,
      project: permission.project,
      sender: coordinator,
      kind: "koordinator-izin",
      izinId: permission.id,
      tool: permission.tool,
      detail: permission.detail ?? null,
      summary: single(permission.summary || permission.tool),
    });
  }
  for (const { project: project, oge: item } of g.koordinatorSorulari) {
    if (item.status !== "bekliyor") continue;
    out.push({
      anahtar: `kanket:${item.id}`,
      time: item.at,
      project: project,
      sender: coordinator,
      kind: "koordinator-anket",
      ogeId: item.id,
      questions: item.questions,
      summary: single(item.text || item.questions.map((s) => s.question).join(" · ")),
    });
  }
  for (const k of g.kartlar) {
    if (!(DECISION_PENDING_APPROVAL as readonly string[]).includes(k.status)) continue;
    out.push({
      anahtar: `onay:${k.id}`,
      time: k.createdAt,
      project: projectSlug(k.project, g.projeler),
      sender: k.role ? { id: k.role, name: roleLabel(k.role) } : coordinator,
      kind: "onay-karti",
      kartId: k.id,
      no: k.no,
      action: k.action,
      risk: k.risk,
      status: k.status,
      description: k.summary ?? null,
      summary: single(k.title),
    });
  }
  return out.sort((a, b) => a.time.localeCompare(b.time));
}

function safe<T>(f: () => T, backup: T): T {
  try {
    return f();
  } catch {
    return backup;
  }
}

export function meetingProjects(db: Db): MeetingProject[] {
  return safe(
    () =>
      db
        .select({
          slug: projects.slug,
          name: projects.name,
          color: projects.accentColor,
          repoPath: projects.repoPath,
        })
        .from(projects)
        .all(),
    [],
  );
}

/** Veritabanından bekleyenler (tablo yoksa ya da kilitliyse ilgili kaynak boş). */
export function meetingPending(
  db: Db,
  projects: readonly MeetingProject[] = meetingProjects(db),
): MeetingPending[] {
  const coordinatorQuestions = safe(
    () =>
      db
        .select({ veri: chatItems.data, project: chatItems.project })
        .from(chatItems)
        .where(
          sql`${chatItems.kind} = 'soru' and coalesce(json_extract(${chatItems.data}, '$.status'), json_extract(${chatItems.data}, '$.durum')) = 'bekliyor'`,
        )
        .all()
        .map((r) => ({
          project: r.project,
          oge: withNewKeys<Extract<ChatItem, { kind: "soru" }>>(
            JSON.parse(r.veri),
            CHAT_ITEM_LEGACY_KEYS,
          ),
        })),
    [],
  );
  const cards = safe(
    () =>
      db
        .select()
        .from(approvalCards)
        .where(inArray(approvalCards.status, [...DECISION_PENDING_APPROVAL]))
        .all(),
    [],
  );
  return pendingGather({
    ekip: safe(() => getTeamActivity(db), null),
    koordinatorSorulari: coordinatorQuestions,
    kartlar: cards,
    projeler: projects,
  });
}
