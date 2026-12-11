// Proje başına koordinatör (2026-10-09, Direktör): arayüzde bir proje seçiliyken kullanıcının koordinatörle
// konuşması o projenin ayrı oturumunda yürür; proje seçili değilken genel oturum. Proje oturumları ilk
// kullanımda açılır ve oturum kaydıyla (resume) kalıcıdır.
// Bağlam: her açılışta sistem istemine yalnız o projenin hafızası (kimlik, durum, kararlar) ve son sohbet
// özeti girer; diğer projelerden yalnız tek satırlık liste.
// Özet: bağlam eşiği aşılınca (oturum boştayken) ve günlük yenilemede sohbet kısa özete çevrilir
// (önceki özetle birleşip sıkıştırılarak), sonra o özetle temiz oturum açılır. Özet dosyası: projenin
// ana checkout'unda .memory/chat-summary.md (git'e girmez; ana checkout denetimi izlenmeyeni saymaz),
// genel oturum için <veri>/koordinator/sohbet-ozeti.md.
// Arşiv (2026-10-30): açılışta ve her özetten sonra özetin kapsadığı eski sohbet diskteki arşiv dosyasına
// taşınır (sohbet-arsivi.ts); ekranda son mesajlar + üstte bu özet görünür.
// Tercihler: özette ayrı tercih listesi tutulmaz; her oturum açılışında kullanıcının profili
// (veri\<profil>.md) güncel hâliyle yeniden okunup bağlama girer (sıfırlanınca ince tercihler
// kaybolmasın; kaynak profil).
// Genel koordinatöre katılan projeler (2026-10-30, GENEL_KOORDINATOR_PROJELERI: Workspace): kendi oturumları
// yok; etiketli cevap, onay/kuyruk mesajı ve ses/sohbet bağlantısı genel oturuma düşer. Eski sohbetleri
// açılışta arşiv dosyasına taşınır; genel oturumun bağlamında proje klasörü, eski özeti ve arşiv yolu yazar.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { MEMORY_FILES, keyedResolve, memoryPath } from "@workspace/shared/yerlesim";
import { basename, dirname } from "node:path";
import { query as sdkQuery } from "@anthropic-ai/claude-agent-sdk";
import { activeChatProjects, chatItemsLater } from "@workspace/db";
import {
  COORDINATOR_CONTEXT_THRESHOLD,
  GENERAL_COORDINATOR_MODEL,
  MODEL_IDS,
  isGeneralCoordinator,
  roleIdentity,
  type ChatItem,
  envValue,
} from "@workspace/shared";
import type { TeamAction, TeamMessage } from "@workspace/db";
import { type TaskOwner, coordinatorProject } from "./task-owner";
import { forwardedReason, redirectCoordinator } from "./coordinator-routing";
import { CoordinatorSession, type CoordinatorDependency } from "./coordinator-session";
import { agentEnv, sdkClaudeExecutable } from "./terminals";
import { claudeBackend } from "../claude/backend";
import { cliText } from "../claude/cli-text";
import { archivePath, moveArchive, moveAllArchive } from "./chat-archive";
import { addressTitled, address } from "@workspace/shared";

export interface ProjectInfo {
  slug: string;
  ad: string;
  renk: string | null;
  /** Projenin ana checkout'u (.hafiza burada). */
  repoPath: string;
}

export interface ManagerDependency extends Omit<CoordinatorDependency, "proje" | "baglamMetni"> {
  /** Kayıtlı projeler (DB projects). */
  projects: () => ProjectInfo[];
  /** Genel oturumun özet klasörü (<veri>/koordinator). */
  generalFolder: string;
  /** Kullanıcının profili; her oturum açılışında yeniden okunup bağlama girer. */
  profilePath?: string;
  /** Sohbet dökümünden özet üretir (varsayılan: tek turluk, araçsız Claude çağrısı). */
  summarizer?: (prompt: string) => Promise<string>;
  /** Çalışanın son işini veren koordinatör (is-sahipleri.json); Genel'e düşen cevabın kopya kararı. */
  taskOwner?: (roleId: string) => TaskOwner | null;
}

/** Bu bağlam büyüklüğü (token) aşılınca oturum boşa çıktığında özetlenip yenilenir. */
export const CONTEXT_THRESHOLD = COORDINATOR_CONTEXT_THRESHOLD;
/** Özet dosyasının üst sınırı (karakter). */
export const SUMMARY_MAX = 4000;
/** Bağlama giren hafıza dosyası başına üst sınır (karakter). */
const FILE_MAX = 3000;
/** Genel oturuma katılan projenin eski sohbet özetinden bağlama giren kısım (karakter). */
const JOINED_SUMMARY_MAX = 1500;
/** Bağlama giren profilin üst sınırı (karakter). */
const PROFILE_MAX = 15_000;
/** Özetçiye giden döküm üst sınırı (karakter; en yenisi kalır). */
const DUMP_MAX = 60_000;
/**
 * Servis açılınca bu süre içinde sohbeti olan proje oturumları da başlar: ekip `koordinator-<slug>` adına
 * yanıtlar, oturum kapalıyken ad ulaşılamaz ve cevap Genel'e düşer (2026-10-19 Hangar v3).
 */
export const PROJECT_OPENING_WINDOW_MS = 24 * 60 * 60 * 1000;
const SUMMARY_MARKER = /^<!-- koordinator-ozet son=(\S+) -->/;

/** Mesajın başındaki `[<proje>]` etiketi (küçük harf); yoksa null. "[Kuyruk #3]" etiket sayılmaz. */
export function projectLabel(text: string): string | null {
  return /^\s*\[([a-z0-9][a-z0-9-]*)\]/i.exec(text)?.[1]?.toLowerCase() ?? null;
}

export const CONTEXT_NOTE = "Context full · chat summarized, new session opened from the summary";
export const MANUAL_NOTE = "New session · chat summarized, new session opened from the summary";

function read(path: string): string {
  try {
    return existsSync(path) ? readFileSync(path, "utf8").trim() : "";
  } catch {
    return "";
  }
}

/** Uzun dosyada baş (kimlik, durum) ya da son (kararlar: en yeniler sonda) korunur. */
function trim(text: string, max: number, last = false): string {
  if (text.length <= max) return text;
  return last ? `…\n${text.slice(-max)}` : `${text.slice(0, max)}\n…`;
}

/** Özet dosyası: işaret satırı (son özetlenen öğenin zamanı) + metin. */
export function readSummary(path: string): { son: string | null; metin: string } {
  const raw = read(path);
  const m = SUMMARY_MARKER.exec(raw);
  return {
    son: m?.[1] ?? null,
    metin: raw
      .replace(SUMMARY_MARKER, "")
      .replace(/^\s*# .*\n/, "")
      .trim(),
  };
}

export function writeSummary(path: string, name: string, last: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const body = trim(text.trim(), SUMMARY_MAX);
  writeFileSync(
    path,
    `<!-- koordinator-ozet son=${last} -->\n# Coordinator chat summary — ${name}\n\n${body}\n`,
    "utf8",
  );
}

/** Sohbet öğelerinden okunur döküm (araç satırları atlanır; en yeni kısım kalır). */
export function dump(items: ChatItem[]): string {
  const lines = items.flatMap((o) => {
    const date = o.at.slice(0, 16).replace("T", " ");
    switch (o.kind) {
      case "kullanici":
        return [`[${date}] ${address()}: ${o.text}`];
      case "asistan":
        return o.text.trim() ? [`[${date}] Coordinator: ${o.text}`] : [];
      case "ekip":
        return [`[${date}] @${o.from}: ${o.text}`];
      case "sistem":
        return [`[${date}] (system) ${o.text}`];
      case "soru": {
        const answer = o.answers
          ? Object.entries(o.answers)
              .map(([s, c]) => `${s} → ${c}`)
              .join("; ")
          : o.status === "atlandi"
            ? "(" + address() + " skipped it)"
            : "(unanswered)";
        return [`[${date}] Coordinator asked: ${o.text} — ${answer}`];
      }
      case "sonuc":
        return [`[${date}] Result card: ${o.title} — ${o.text}`];
      default:
        return [];
    }
  });
  const text = lines.join("\n");
  return text.length > DUMP_MAX ? `…\n${text.slice(-DUMP_MAX)}` : text;
}

export function summaryPrompt(name: string, previous: string, newDump: string): string {
  return `Below is the latest part of the conversation between ${addressTitled()} and the coordinator ("${name}").
Turn it into a SHORT summary, written in the language ${address()} writes in, to be used as the context of the next coordinator session.

Rules:
- At most 300 words; do not use tools, write only the summary. Exactly these two sections, in this order:
  ## Ongoing work
  ## Decisions
- Ongoing work: who, what, which file/branch/card, open questions. Drop finished work.
- Decisions: decisions that were made and still hold, short. Delete the ones that no longer apply.
- Do not list ${address()}'s general preferences separately: they are kept in the profile file and enter the new session separately.
- MERGE the previous summary with the new transcript and compress it.

Previous summary:
${previous || "(none)"}

New transcript:
${newDump}`;
}

/** Tek turluk, araçsız özet çağrısı (koordinatör oturumundan bağımsız). */
async function defaultSummarizer(prompt: string): Promise<string> {
  if (claudeBackend("oneshot") === "cli") {
    return cliText({
      model: MODEL_IDS.sonnet55,
      prompt,
      env: agentEnv("koordinator"),
      maxTurns: 1,
      thinking: true,
    });
  }
  let result = "";
  const q = sdkQuery({
    prompt: prompt,
    options: {
      model: MODEL_IDS.sonnet55,
      maxTurns: 1,
      allowedTools: [],
      pathToClaudeCodeExecutable: sdkClaudeExecutable(),
      env: agentEnv("koordinator"),
      extraArgs: { "strict-mcp-config": null },
    },
  });
  for await (const m of q) {
    if (m.type === "result" && m.subtype === "success") result = m.result;
  }
  return result.trim();
}

export class CoordinatorManager {
  readonly general: CoordinatorSession;
  private readonly withProject = new Map<string, CoordinatorSession>();
  private readonly summarizing = new Set<CoordinatorSession>();

  constructor(private readonly d: ManagerDependency) {
    this.general = new CoordinatorSession({
      ...d,
      // Genel koordinatör de Opus 5.5 (kullanıcı, 2026-12-01; Fable 5.2 denemesi bitti); model
      // tek sabitten (GENEL_KOORDINATOR_MODELI) okunur.
      role: { ...d.role, model: GENERAL_COORDINATOR_MODEL },
      baglamMetni: () => this.baglamMetni(null),
      chatSource: () => this.chatSource(null),
      teamArrived: (item) => this.redirectTeam(item),
      forwardCoordinator: (to, message, sender) =>
        this.forwardCoordinator(null, to, message, sender),
    });
  }

  /**
   * Koordinatör oturumunun başka bir koordinatöre yazdığı SendMessage (koordinator-yonlendirme.ts):
   * hedef oturuma sistem içinden verilir (kapalıysa açılır, meşgul/sesliyse bekletilir). Modele
   * gösterilecek nedeni döner; koordinatöre gitmiyorsa null (SendMessage olduğu gibi gider).
   */
  forwardCoordinator(
    source: string | null,
    to: string,
    message: string,
    sender: string,
  ): string | null {
    const decision = redirectCoordinator({
      kaynak: source,
      to,
      message: message,
      projectExists: (slug) => Boolean(this.projeBul(slug)),
      prefix: envValue("WORKSPACE_SESSION_PREFIX", "WORKSPACE_OTURUM_ONEKI") ?? "",
    });
    if (decision.tur === "dokunma") return null;
    const target = this.session(decision.target);
    if (target.project === source) return null;
    const held = target.coordinatorMessage(sender, message);
    this.d.log.info(
      { kaynak: source, to, target: target.sessionName, bekletildi: held },
      "coordinator message delivered",
    );
    const name = target.project
      ? `the ${target.baglam.name} coordinator`
      : "the general coordinator";
    return forwardedReason(name, held);
  }

  /** Oturumun arşiv dosyası ve ekranın üstündeki özet. */
  chatSource(slug: string | null): {
    arsiv: string;
    ozet: string | null;
    ozetZamani: string | null;
  } {
    const o = readSummary(this.summaryPath(slug));
    return {
      arsiv: archivePath(this.d.generalFolder, this.projeBul(slug)?.slug ?? null),
      ozet: o.metin || null,
      ozetZamani: o.son,
    };
  }

  /** Özetin kapsadığı, ekran penceresinden önceki sohbeti arşive taşır (hata oturumu durdurmaz). */
  archive(o: CoordinatorSession): number {
    try {
      const last = readSummary(this.summaryPath(o.project)).son;
      if (!last) return 0;
      const n = moveArchive(
        this.d.db,
        o.project,
        archivePath(this.d.generalFolder, o.project),
        last,
      );
      if (n) this.d.log.info({ proje: o.project, n }, "old chat moved to the archive");
      return n;
    } catch (err) {
      this.d.log.warn({ err, proje: o.project }, "chat could not be moved to the archive");
      return 0;
    }
  }

  /**
   * Genel oturuma düşen ekip cevabının proje sohbetine kopyası (2026-10-30 çift bildirim düzeltmesi):
   * - işi Genel verdiyse cevap yerini bulmuştur, etiket ne olursa olsun kopya yok (eskiden `[workspace]`
   *   etiketli cevap Workspace sohbetine de düşüyordu);
   * - işi bir proje oturumu verdiyse cevap ona ulaşamamıştır (çalışan kancası etiketsiz düz
   *   `koordinator` mesajını genelde bırakır): kopya o projenin sohbetine, oturum gerekirse açılır;
   * - iş sahibi kaydı yoksa `[<proje>]` etiketine göre (eski davranış);
   * - genel koordinatöre katılan projede (Workspace, `[workspace]`) kopya yok: cevap zaten Genel'de.
   */
  private redirectTeam(item: Extract<ChatItem, { kind: "ekip" }>): void {
    let owner: TaskOwner | null = null;
    try {
      owner = this.d.taskOwner?.(roleIdentity(item.from)) ?? null;
    } catch (err) {
      this.d.log.warn(
        { err, kimden: item.from },
        "task owner could not be read; copying the team reply by tag",
      );
      owner = null;
    }
    const slug = owner ? coordinatorProject(owner.coordinator) : projectLabel(item.text);
    const p = this.sessionProject(slug);
    if (p) this.session(p.slug).teamCopy(item);
  }

  private projeBul(slug: string | null | undefined): ProjectInfo | undefined {
    if (!slug) return undefined;
    try {
      // slug ya da depo klasör adı (onay kartındaki proje alanı depo adıdır)
      const l = this.d.projects();
      const name = slug.toLowerCase();
      return (
        l.find((p) => p.slug === name) ?? l.find((p) => basename(p.repoPath).toLowerCase() === name)
      );
    } catch {
      return undefined;
    }
  }

  /** Kendi oturumu olan proje; bilinmeyen ya da genel koordinatöre katılan projede undefined. */
  private sessionProject(slug: string | null | undefined): ProjectInfo | undefined {
    const p = this.projeBul(slug);
    return p && !isGeneralCoordinator(p.slug) ? p : undefined;
  }

  /** Genel koordinatöre katılan kayıtlı projeler. */
  private participants(): ProjectInfo[] {
    try {
      return this.d.projects().filter((p) => isGeneralCoordinator(p.slug));
    } catch {
      return [];
    }
  }

  /**
   * Projenin oturumu (ilk kullanımda oluşur); proje yok, bilinmiyor ya da genel koordinatöre katılmışsa
   * genel oturum.
   */
  session(slug?: string | null): CoordinatorSession {
    const p = this.sessionProject(slug);
    if (!p) return this.general;
    let o = this.withProject.get(p.slug);
    if (!o) {
      o = new CoordinatorSession({
        ...this.d,
        project: { slug: p.slug, ad: p.ad, renk: p.renk },
        baglamMetni: () => this.baglamMetni(p.slug),
        chatSource: () => this.chatSource(p.slug),
        forwardCoordinator: (to, message, sender) =>
          this.forwardCoordinator(p.slug, to, message, sender),
      });
      this.withProject.set(p.slug, o);
      this.archive(o);
    }
    return o;
  }

  hepsi(): CoordinatorSession[] {
    return [this.general, ...this.withProject.values()];
  }

  start(): void {
    this.general.start();
    // Mevcut uzun sohbet ilk açılışta arşiv düzenine geçer (start yarım kalan öğeleri kapattıktan sonra).
    this.archive(this.general);
    // Genel koordinatöre katılan projelerin veritabanında kalan sohbeti arşivine taşınır (silinmez).
    for (const p of this.participants()) {
      try {
        const n = moveAllArchive(this.d.db, p.slug, archivePath(this.d.generalFolder, p.slug));
        if (n) this.d.log.info({ proje: p.slug, n }, "joined project's chat moved to the archive");
      } catch (err) {
        this.d.log.warn(
          { err, proje: p.slug },
          "joined project's chat could not be moved to the archive",
        );
      }
    }
    // Yakın zamanda kullanılan proje oturumları da açılır; adları ekip için hemen ulaşılabilir olsun.
    const now = this.d.now?.() ?? Date.now();
    let active: string[] = [];
    try {
      active = activeChatProjects(
        this.d.db,
        new Date(now - PROJECT_OPENING_WINDOW_MS).toISOString(),
      );
    } catch (err) {
      this.d.log.warn({ err }, "active project sessions could not be read");
    }
    for (const slug of active) {
      const o = this.session(slug);
      if (o !== this.general) o.start();
    }
  }

  summaryPath(slug: string | null): string {
    const p = this.projeBul(slug);
    return p
      ? memoryPath(p.repoPath, MEMORY_FILES.chatSummary)
      : keyedResolve(this.d.generalFolder, "veri/koordinator", "sohbet-ozeti.md");
  }

  /** Oturumun sistem istemine eklenen bağlam: yalnız o projenin hafızası + özet + proje listesi. */
  baglamMetni(slug: string | null): string {
    const p = this.projeBul(slug);
    let projects: ProjectInfo[] = [];
    try {
      projects = this.d.projects();
    } catch {
      projects = [];
    }
    const list =
      projects.map((x) => `- ${x.slug} — ${x.ad}`).join("\n") || "- (no registered projects)";
    const summary = readSummary(this.summaryPath(slug)).metin;
    const profileText = this.d.profilePath ? trim(read(this.d.profilePath), PROFILE_MAX) : "";
    const profile =
      profileText &&
      `### ${address()}'s profile (current; use it for every choice you are unsure about)\n${profileText}`;
    if (!p) {
      const joined = projects
        .filter((x) => isGeneralCoordinator(x.slug))
        .map((x) => {
          const old = trim(
            readSummary(memoryPath(x.repoPath, MEMORY_FILES.chatSummary)).metin,
            JOINED_SUMMARY_MAX,
          );
          return [
            `### ${x.ad} (\`${x.slug}\`) work in this session`,
            `${x.ad} has no separate coordinator; you run its work (project folder: ${x.repoPath}, ` +
              `memory \`.memory\`). When you give a worker a task, start the message with \`[${x.slug}]\`; the reply comes back to you. ` +
              `The old ${x.ad} chat was not deleted, it is in the archive: ${archivePath(this.d.generalFolder, x.slug)} ` +
              "(one JSON per line; if " +
              address() +
              " asks about an old conversation, read it there).",
            old && `Summary of the old ${x.ad} chat:\n${old}`,
          ]
            .filter(Boolean)
            .join("\n");
        });
      return [
        "## Context of this session: General",
        "No project is selected in the UI; this is the general conversation. If project-specific work comes up, read that project's `.memory` folder; " +
          "for long-running project work, suggest that " +
          address() +
          " pick that project in the sidebar (the project has its own session). " +
          "The reply to work you assigned comes only to you (even if its tag points at a project); you handle it. " +
          "If the reply to work given by a project session lands on you, the system also forwards it to that project's session and " +
          "it is handled there; do not start extra work for those.",
        profile,
        ...joined,
        summary && `### Latest chat summary\n${summary}`,
        `### Projects\n${list}`,
      ]
        .filter(Boolean)
        .join("\n\n");
    }
    const file = (name: string, last = false) => {
      const m = trim(read(memoryPath(p.repoPath, `${name}.md`)), FILE_MAX, last);
      return m && `### ${name}.md\n${m}`;
    };
    return [
      `## Context of this session: project ${p.ad} (\`${p.slug}\`)`,
      `This conversation is only about ${p.ad} (project folder: ${p.repoPath}). When you hand work to a specialist, start the message with ` +
        `\`[${p.slug}]\`; replies come back to this session (\`koordinator-${p.slug}\`). If work concerns another project, ` +
        "do not do it yourself: forward it with SendMessage to `koordinator-<project>`, starting the message with `[<project>]` " +
        "(the system hands it to that project's chat; it does not land in the General conversation) and tell " +
        address() +
        " in one sentence which project " +
        "you forwarded it to. The details of other projects are not in this session.",
      profile,
      file("identity"),
      file("status"),
      file("decisions", true),
      summary && `### Latest chat summary\n${summary}`,
      `### Other projects (names only)\n${list}`,
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  /**
   * Oturumun son özetten bu yana sohbetini özetler (önceki özetle birleştirip), dosyaya yazar ve oturumu
   * o özetle yeni (fresh) açar. Özet üretilemezse yine de yenilenir (eski özet kalır).
   */
  async summarizeAndRefresh(
    o: CoordinatorSession,
    not: string,
    opts: { ifIdle?: boolean } = {},
  ): Promise<boolean> {
    if (this.summarizing.has(o)) return false;
    this.summarizing.add(o);
    try {
      const path = this.summaryPath(o.project);
      const previous = readSummary(path);
      const items = chatItemsLater(this.d.db, o.project, previous.son);
      const text = dump(items);
      if (text.trim()) {
        try {
          const summary = await (this.d.summarizer ?? defaultSummarizer)(
            summaryPrompt(o.baglam.name, previous.metin, text),
          );
          if (summary) writeSummary(path, o.baglam.name, items.at(-1)!.at, summary);
        } catch (err) {
          this.d.log.warn({ err, proje: o.project }, "chat summary could not be written");
        }
      }
      // Özet yazılırken kullanıcı yazdıysa süren tura dokunulmaz; sonraki yoklamada yeniden denenir.
      if (opts.ifIdle && o.snapshot().busy) return false;
      o.yenile(not);
      this.archive(o);
      o.publishPrevious();
      this.d.log.info({ proje: o.project }, "coordinator session summarized and renewed");
      return true;
    } finally {
      this.summarizing.delete(o);
    }
  }

  /** Dakikada bir: bağlamı eşiği aşan boştaki oturumu özetleyip yeniler. */
  tick(): void {
    for (const o of this.hepsi()) {
      const s = o.snapshot();
      if (s.open && !s.busy && o.baglamToken > CONTEXT_THRESHOLD)
        void this.summarizeAndRefresh(o, CONTEXT_NOTE, { ifIdle: true });
    }
  }

  /**
   * Arayüzdeki "Yeni oturum" düğmesi: boştaki otomatik yenilemeyle aynı yol (özet → güncel profil + özetle
   * yeni oturum). Oturum çalışıyorsa dokunulmaz (düğme de pasif); özet sürerken kullanıcı yazarsa iptal.
   */
  refreshManual(o: CoordinatorSession): Promise<boolean> {
    if (o.snapshot().busy) return Promise.resolve(false);
    return this.summarizeAndRefresh(o, MANUAL_NOTE, { ifIdle: true });
  }

  /** Günlük yenileme (GunlukYenileme): tüm oturumlar özetlenip yenilenir. */
  yenile(not: string): void {
    for (const o of this.hepsi()) void this.summarizeAndRefresh(o, not);
  }

  /** Ekip durumu için tek "koordinator" üyesi: herhangi bir oturum çalışıyorsa meşgul. */
  snapshot(): {
    id: string;
    open: boolean;
    lastOutputAt: number;
    busy: boolean;
    eylem?: TeamAction;
    model: string;
  } {
    const all = this.hepsi().map((o) => o.snapshot());
    const busy = all.find((s) => s.busy);
    const action = busy?.eylem;
    return {
      id: this.general.snapshot().id,
      // Ekip kaydındaki tek "koordinator" üyesi genel oturumdur; proje oturumları modellerde.
      model: this.general.model,
      open: all.some((s) => s.open),
      lastOutputAt: Math.max(...all.map((s) => s.lastOutputAt)),
      busy: Boolean(busy),
      ...(action ? { eylem: action } : {}),
    };
  }

  /** Oturum anahtarı ("genel" ya da proje slug'ı) → gerçek model (koordinatör model etiketi). */
  modeller(): Record<string, string> {
    return Object.fromEntries(this.hepsi().map((o) => [o.project ?? "genel", o.model]));
  }

  /** Bütün oturumların bekleyen izin kartları. */
  pendingPermissions() {
    return this.hepsi().flatMap((o) => o.pendingPermissions());
  }

  messages(): TeamMessage[] {
    return this.hepsi().flatMap((o) => o.messages());
  }

  /** Kuyruk/onay mesajı: proje oturumu açıksa (ya da proje biliniyorsa) oraya, yoksa genele. */
  submit(text: string, project?: string | null): boolean {
    return this.session(project).submit(text);
  }

  stop(): void {
    for (const o of this.hepsi()) o.stop();
  }
}
