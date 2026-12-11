// Onay kartları: `onay` CLI (ekip açar), web (Onaylar sayfası, karar), koordinatör (kararı işler)
// ve sesli mod (bekleyenleri oku) ortak kullanır.
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "./client";
import {
  approvalCards,
  type ApprovalCardStatus,
  type ApprovalAction,
  type ApprovalDecision,
  type ApprovalCard,
  type ApprovalRisk,
} from "./schema";

export interface ApprovalInput {
  baslik: string;
  ozet: string;
  proje?: string | null;
  onizleme?: string | null;
  /** Önceki hâlin görseli (önce/sonra). */
  once?: string | null;
  /** Ek görseller (galeri). */
  gorseller?: string[];
  /** Teknik ayrıntı (kartta katlı). */
  teknik?: string | null;
  gerekce?: string | null;
  alternatifler?: string[];
  risk?: number;
  eylem?: string;
  rol?: string | null;
  dal?: string | null;
  commit?: string | null;
  worktree?: string | null;
  yayinKomutu?: string | null;
}

/** Direktör kararını bekleyen (karar verilebilir) durumlar. */
export const OPEN_STATES: readonly ApprovalCardStatus[] = ["bekliyor", "hata", "yeniden_onay"];
const ACTIONS: readonly ApprovalAction[] = ["birlestir", "yayinla", "bilgi"];

function verify(g: ApprovalInput): {
  risk: ApprovalRisk;
  eylem: ApprovalAction;
  alternatifler: string;
} {
  if (!g.baslik?.trim()) throw new Error("Başlık boş olamaz.");
  if (!g.ozet?.trim()) throw new Error("Özet boş olamaz.");
  const risk = g.risk ?? 1;
  if (![0, 1, 2].includes(risk)) throw new Error("Risk 0, 1 ya da 2 olmalı.");
  const action = (g.eylem ?? "birlestir") as ApprovalAction;
  if (!ACTIONS.includes(action)) throw new Error("Eylem: birlestir | yayinla | bilgi.");
  if (action === "birlestir" && !g.worktree) {
    throw new Error("Birleştirme kartı dalın worktree'sinden açılmalı (worktree yolu yok).");
  }
  if (action === "yayinla" && !g.yayinKomutu?.trim()) {
    throw new Error("Yayın kartı için --yayin-komutu gerekli.");
  }
  const alternatives = JSON.stringify((g.alternatifler ?? []).map((a) => a.trim()).filter(Boolean));
  return { risk: risk as ApprovalRisk, eylem: action, alternatifler: alternatives };
}

function fields(g: ApprovalInput) {
  const v = verify(g);
  return {
    title: g.baslik.trim(),
    summary: g.ozet.trim(),
    project: g.proje?.trim() || null,
    preview: g.onizleme?.trim() || null,
    before: g.once?.trim() || null,
    images: JSON.stringify((g.gorseller ?? []).map((x) => x.trim()).filter(Boolean)),
    technical: g.teknik?.trim() || null,
    rationale: g.gerekce?.trim() || null,
    alternatives: v.alternatifler,
    risk: v.risk,
    action: v.eylem,
    role: g.rol?.trim() || null,
    branch: g.dal?.trim() || null,
    commit: g.commit?.trim() || null,
    worktree: g.worktree?.trim() || null,
    publishCommand: g.yayinKomutu?.trim() || null,
  };
}

export function approvalOpen(db: Db, g: ApprovalInput): ApprovalCard {
  const f = fields(g);
  const max = db
    .select({ no: sql<number>`coalesce(max(${approvalCards.no}), 0)` })
    .from(approvalCards)
    .get();
  return db
    .insert(approvalCards)
    .values({ ...f, no: (max?.no ?? 0) + 1 })
    .returning()
    .get();
}

/** Revize sonrası aynı kartı yeniden sunar (geçmiş kaybolmasın diye yeni kart açılmaz). */
export function approvalRefresh(
  db: Db,
  ref: string | number,
  g: ApprovalInput,
): ApprovalCard | null {
  const card = approvalFind(db, ref);
  if (!card) return null;
  if (card.status === "onaylandi" || card.status === "isleniyor") {
    throw new Error(`#${card.no} ${card.status}; yeniden sunulamaz.`);
  }
  return (
    db
      .update(approvalCards)
      .set({
        ...fields(g),
        status: "bekliyor",
        decision: null,
        decidedAt: null,
        processedAt: null,
        result: null,
      })
      .where(eq(approvalCards.id, card.id))
      .returning()
      .get() ?? null
  );
}

export function approvalFind(db: Db, ref: string | number): ApprovalCard | undefined {
  const no = typeof ref === "number" ? ref : /^\d+$/.test(ref) ? Number(ref) : null;
  return no !== null
    ? db.select().from(approvalCards).where(eq(approvalCards.no, no)).get()
    : db
        .select()
        .from(approvalCards)
        .where(eq(approvalCards.id, String(ref)))
        .get();
}

/** Bekleyenler önce (eskiden yeniye), sonra kararı verilmişler (yeniden eskiye). */
export function approvalList(db: Db, option: { hepsi?: boolean } = {}): ApprovalCard[] {
  const open = db
    .select()
    .from(approvalCards)
    .where(
      inArray(approvalCards.status, [
        "bekliyor",
        "isleniyor",
        "hata",
        "revizede",
        "yeniden_onay",
        "koordinatorde",
      ]),
    )
    .orderBy(asc(approvalCards.no))
    .all();
  if (!option.hepsi) return open;
  const closed = db
    .select()
    .from(approvalCards)
    .where(inArray(approvalCards.status, ["onaylandi", "reddedildi", "kapandi"]))
    .orderBy(desc(approvalCards.no))
    .limit(50)
    .all();
  return [...open, ...closed];
}

export function pendingApprovalCount(db: Db): number {
  return (
    db
      .select({ n: sql<number>`count(*)` })
      .from(approvalCards)
      .where(inArray(approvalCards.status, [...OPEN_STATES]))
      .get()?.n ?? 0
  );
}

/**
 * Direktör kararı (web/sesli). Yalnız açık karta verilir; işlenmesi koordinatördedir.
 * Düzelt ve Reddet not ister (uzmana iletilir / profile yazılır).
 */
export function approvalDecisionVer(
  db: Db,
  id: string,
  decision: ApprovalDecision,
  not?: string | null,
  now = new Date(),
): ApprovalCard | null {
  const clean = not?.trim() || null;
  if ((decision === "duzelt" || decision === "reddet") && !clean) {
    throw new Error(decision === "duzelt" ? "Düzeltme notu gerekli." : "Ret nedeni gerekli.");
  }
  return (
    db
      .update(approvalCards)
      .set({
        decision: decision,
        note: clean,
        status:
          decision === "onayla" ? "isleniyor" : decision === "duzelt" ? "revizede" : "reddedildi",
        decidedAt: now.toISOString(),
        processedAt: null,
        result: null,
      })
      .where(and(eq(approvalCards.id, id), inArray(approvalCards.status, [...OPEN_STATES])))
      .returning()
      .get() ?? null
  );
}

/** Koordinatörün işleyeceği kararlar (karar verilmiş, henüz işlenmemiş). */
export function toProcessApprovals(db: Db): ApprovalCard[] {
  return db
    .select()
    .from(approvalCards)
    .where(and(isNotNull(approvalCards.decision), isNull(approvalCards.processedAt)))
    .orderBy(asc(approvalCards.decidedAt))
    .all();
}

export function approvalProcessed(
  db: Db,
  id: string,
  status: ApprovalCardStatus,
  result: string,
  now = new Date(),
): void {
  db.update(approvalCards)
    .set({ status: status, result: result, processedAt: now.toISOString() })
    .where(eq(approvalCards.id, id))
    .run();
}

/**
 * Onaylanan birleştirme olmadı (çakışma, kontrol hatası, onaydan sonra eklenen commit…): kart kullanıcıya
 * dönmez, koordinatör düzeltir. Kullanıcının onayı (karar) korunur; `onay birlestir <n>` ile tamamlanır.
 */
export function approvalCoordinatorHandOver(
  db: Db,
  id: string,
  result: string,
  now = new Date(),
): ApprovalCard | null {
  return (
    db
      .update(approvalCards)
      .set({ status: "koordinatorde", result: result, processedAt: now.toISOString() })
      .where(eq(approvalCards.id, id))
      .returning()
      .get() ?? null
  );
}

const CLOSED_STATES: readonly ApprovalCardStatus[] = ["onaylandi", "reddedildi", "kapandi"];

/**
 * Kartı işlem yapmadan kapatır (koordinatör; ör. iş zaten başka yoldan girdi). Ret değildir: profile
 * yazılmaz, uzmana dönmez; bekleyen karar da işlenmez. Zaten kapalı kartta null.
 */
export function approvalClose(
  db: Db,
  id: string,
  reason: string,
  now = new Date(),
): ApprovalCard | null {
  if (!reason.trim()) throw new Error("Kapatma nedeni boş olamaz.");
  const card = approvalFind(db, id);
  if (!card || CLOSED_STATES.includes(card.status)) return null;
  return (
    db
      .update(approvalCards)
      .set({
        status: "kapandi",
        result: `Kapatıldı: ${reason.trim()}`,
        processedAt: now.toISOString(),
      })
      .where(eq(approvalCards.id, id))
      .returning()
      .get() ?? null
  );
}

export const CORRECTION_TITLE = "Koordinatör düzeltmesi:";
export const FIRST_ERROR_TITLE = "Birleşmeme nedeni (ilk deneme):";

/** `onay birlestir` sonrası: onaydan sonra eklenen commit'ler şeffaflık için sonuçta listelenir. */
export function approvalCoordinatorMerged(
  db: Db,
  id: string,
  corrections: string[],
  output: string,
  now = new Date(),
): ApprovalCard | null {
  const summary = corrections.length
    ? `Main'e birleşti (koordinatör düzeltmesiyle).\n${CORRECTION_TITLE}\n${corrections.join("\n")}`
    : "Main'e birleşti (koordinatör yeniden denedi; dalda yeni commit yok).";
  // İlk birleşmeme nedeni (çakışan dosya, düşen test) kaybolmasın: sonuçta ayrı bölüm olarak kalır.
  const previous = approvalFind(db, id)?.result?.trim();
  const firstError = previous ? `\n\n${FIRST_ERROR_TITLE}\n${previous.slice(0, 1500)}` : "";
  return (
    db
      .update(approvalCards)
      .set({
        status: "onaylandi",
        result: `${summary}${firstError}\n\n${output.slice(-1500)}`.trim(),
        processedAt: now.toISOString(),
      })
      .where(and(eq(approvalCards.id, id), eq(approvalCards.status, "koordinatorde")))
      .returning()
      .get() ?? null
  );
}

/** Sonuçtaki koordinatör düzeltmesi commit'leri (yoksa boş). */
export function correctionList(k: Pick<ApprovalCard, "result">): string[] {
  const s = k.result ?? "";
  const i = s.indexOf(`${CORRECTION_TITLE}\n`);
  if (i < 0) return [];
  return s
    .slice(i + CORRECTION_TITLE.length + 1)
    .split("\n\n")[0]!
    .split("\n")
    .filter(Boolean);
}

export function alternativeList(k: Pick<ApprovalCard, "alternatives">): string[] {
  try {
    const v = JSON.parse(k.alternatives) as unknown;
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

/** Ek görseller (JSON dizi). */
export function imageList(k: Pick<ApprovalCard, "images">): string[] {
  try {
    const v = JSON.parse(k.images) as unknown;
    return Array.isArray(v) ? v.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

const ACTION_NAME: Record<ApprovalAction, string> = {
  birlestir: "birleştirme",
  yayinla: "yayın",
  bilgi: "bilgi",
};

/**
 * Sesli mod ve koordinatör için kısa okuma metni: kart kart tek cümle.
 * Örnek: "2 bekleyen onay. Bir: Onaylar sayfası — … Risk 1, birleştirme. İki: …"
 */
export function pendingApprovalSummary(cards: ApprovalCard[]): string {
  const open = cards.filter((k) => OPEN_STATES.includes(k.status));
  if (open.length === 0) return "Bekleyen onay yok.";
  const order = ["Bir", "İki", "Üç", "Dört", "Beş", "Altı", "Yedi", "Sekiz", "Dokuz", "On"];
  const lines = open.slice(0, 10).map((k, i) => {
    const project = k.project ? ` (${k.project})` : "";
    const error =
      k.status === "hata"
        ? " Önceki deneme hata verdi."
        : k.status === "yeniden_onay"
          ? " Onaydan sonra dala yeni commit eklendi, yeniden onay gerekli."
          : "";
    return `${order[i]}: ${k.title}${project} — ${k.summary} Risk ${k.risk}, ${ACTION_NAME[k.action]}.${error}`;
  });
  const excess = open.length > 10 ? ` Ve ${open.length - 10} kart daha.` : "";
  return `${open.length} bekleyen onay. ${lines.join(" ")}${excess}`;
}
