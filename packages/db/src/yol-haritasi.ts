// Yol haritası veri katmanı (2026-12-03): hedef, aşamalar, maddeler ve açık takıldı/karar kayıtları.
// Kural: ilerleme = kapanan madde / toplam madde; ekrandaki her satır gerçek bir kayda dayanır.
import { and, asc, eq, isNull, like } from "drizzle-orm";
import type { Db } from "./client";
import { stageItems, stages, pathTargets, pathRecords } from "./schema";

export interface PathItem {
  id: string;
  sira: number;
  text: string;
  kapali: boolean;
  done: string | null;
  isNo: number | null;
}
export interface PathStage {
  id: string;
  sira: number;
  name: string;
  olcut: string | null;
  sahip: "ekip" | "yonetici";
  status: "sirada" | "suruyor" | "beklemede" | "bitti";
  basladi: string | null;
  done: string | null;
  sonHareket: string | null;
  items: PathItem[];
}
export interface PathMap {
  project: string;
  hedef: string;
  asamalar: PathStage[];
}
export interface PathRecord {
  id: string;
  project: string;
  asamaSira: number | null;
  kind: "takildi" | "karar";
  text: string;
  kaynak: string | null;
  olusturuldu: string;
  kapandi: string | null;
}

/** Takıldı kaydı bu kadar günden eskiyse açık listede gösterilmez. */
export const STUCK_DAY = 14;
const DAY_MS = 86_400_000;

/** İşlem (transaction) içi ve dışı ortak alt küme. */
type Data = Pick<Db, "select" | "insert" | "update" | "delete">;

export class PathError extends Error {}

// Aşamalar ve maddeler tek seferde okunur (aşama başına sorgu yok): Gündem bunu 400 ms'de bir çağırır.
function maps(db: Db, targets: { project: string; goal: string }[], project?: string): PathMap[] {
  if (!targets.length) return [];
  const stageRows = (
    project ? db.select().from(stages).where(eq(stages.project, project)) : db.select().from(stages)
  )
    .orderBy(asc(stages.project), asc(stages.position))
    .all();
  const entryRows = (
    project
      ? db
          .select()
          .from(stageItems)
          .where(like(stageItems.id, `${project}:%`))
      : db.select().from(stageItems)
  )
    .orderBy(asc(stageItems.stage), asc(stageItems.position))
    .all();
  const items = new Map<string, PathItem[]>();
  for (const m of entryRows) {
    const list = items.get(m.stage) ?? [];
    list.push({
      id: m.id,
      sira: m.position,
      text: m.text,
      kapali: m.closed === 1,
      done: m.doneAt,
      isNo: m.taskNo,
    });
    items.set(m.stage, list);
  }
  const stageList = new Map<string, PathStage[]>();
  for (const a of stageRows) {
    const list = stageList.get(a.project) ?? [];
    list.push({
      id: a.id,
      sira: a.position,
      name: a.name,
      olcut: a.criterion,
      sahip: a.owner,
      status: a.status,
      basladi: a.startedAt,
      done: a.doneAt,
      sonHareket: a.lastActivityAt,
      items: items.get(a.id) ?? [],
    });
    stageList.set(a.project, list);
  }
  return targets.map((h) => ({
    project: h.project,
    hedef: h.goal,
    asamalar: stageList.get(h.project) ?? [],
  }));
}

export function pathMaps(db: Db): PathMap[] {
  return maps(db, db.select().from(pathTargets).orderBy(asc(pathTargets.project)).all());
}

export function pathMap(db: Db, project: string): PathMap | null {
  const h = db.select().from(pathTargets).where(eq(pathTargets.project, project)).get();
  return h ? maps(db, [h], project)[0]! : null;
}

export function pathSummary(h: PathMap): {
  total: number;
  kapanan: number;
  ratio: number;
  asamaSayisi: number;
  suAnki: { sira: number; name: string; kapanan: number; total: number } | null;
  sonHareket: string | null;
} {
  let total = 0;
  let closing = 0;
  let end: { t: number; s: string } | null = null;
  const tryValue = (s: string | null) => {
    if (!s) return;
    const t = Date.parse(s);
    if (Number.isNaN(t)) return;
    if (!end || t > end.t) end = { t, s };
  };
  for (const a of h.asamalar) {
    tryValue(a.basladi);
    tryValue(a.done);
    tryValue(a.sonHareket);
    for (const m of a.items) {
      total++;
      if (m.kapali) {
        closing++;
        tryValue(m.done);
      }
    }
  }
  const s = h.asamalar.find((a) => a.status === "suruyor");
  return {
    total: total,
    kapanan: closing,
    ratio: total ? closing / total : 0,
    asamaSayisi: h.asamalar.length,
    suAnki: s
      ? {
          sira: s.sira,
          name: s.name,
          kapanan: s.items.filter((m) => m.kapali).length,
          total: s.items.length,
        }
      : null,
    sonHareket: (end as { t: number; s: string } | null)?.s ?? null,
  };
}

/**
 * gun+1 değerli dizi; i. değer, (now - (gun-i)) gününün (UTC) sonundaki kapanan/toplam oranı.
 * Tarihi null olan kapalı madde baştan beri kapalı sayılır. Payda bugünkü toplamdır.
 */
export function progressHistory(h: PathMap, opts: { gun: number; now: Date }): number[] {
  const items = h.asamalar.flatMap((a) => a.items);
  const total = items.length;
  const today = Date.UTC(
    opts.now.getUTCFullYear(),
    opts.now.getUTCMonth(),
    opts.now.getUTCDate(),
    23,
    59,
    59,
    999,
  );
  const closedTimes = items
    .filter((m) => m.kapali)
    .map((m) => (m.done ? Date.parse(m.done) : Number.NEGATIVE_INFINITY));
  const result: number[] = [];
  for (let i = 0; i <= opts.gun; i++) {
    const limit = today - (opts.gun - i) * DAY_MS;
    const n = closedTimes.filter((t) => t <= limit).length;
    result.push(total ? n / total : 0);
  }
  return result;
}

/** `from` ve sonrasındaki aşama başlama/bitiş anları, eskiden yeniye. */
export function stageTransitions(
  h: PathMap,
  from: Date,
): { tarih: string; asama: string; kind: "basladi" | "bitti" }[] {
  const list: { tarih: string; asama: string; kind: "basladi" | "bitti" }[] = [];
  // Tarihi yazılmamış aşamada (ör. tohum verisi) maddelerden türetilir: biten aşama son kapanan
  // maddesinde biter; süren aşama önceki aşamanın bitişinde, yoksa ilk kapanan maddesinde başlar.
  const entryDates = (a: PathStage) =>
    a.items.flatMap((m) => (m.done ? [m.done] : [])).sort((x, y) => Date.parse(x) - Date.parse(y));
  let previousEnd: string | null = null;
  for (const a of [...h.asamalar].sort((x, y) => x.sira - y.sira)) {
    const dates = entryDates(a);
    const done = a.done ?? (a.status === "bitti" ? (dates.at(-1) ?? null) : null);
    const started =
      a.basladi ?? (a.status === "suruyor" ? (previousEnd ?? dates[0] ?? null) : null);
    if (started && Date.parse(started) >= from.getTime())
      list.push({ tarih: started, asama: a.name, kind: "basladi" });
    if (done && Date.parse(done) >= from.getTime())
      list.push({ tarih: done, asama: a.name, kind: "bitti" });
    if (done) previousEnd = done;
  }
  return list.sort((x, y) => Date.parse(x.tarih) - Date.parse(y.tarih));
}

function pathRecord(r: typeof pathRecords.$inferSelect): PathRecord {
  return {
    id: r.id,
    project: r.project,
    asamaSira: r.stagePosition,
    kind: r.kind,
    text: r.text,
    kaynak: r.source,
    olusturuldu: r.createdAt,
    kapandi: r.closedAt,
  };
}

/** takildi: kapanmamış ve 14 günden yeni; karar: kapanmamışların hepsi. Yeniden eskiye. */
export function openPathRecords(db: Db, now: Date = new Date()): PathRecord[] {
  const threshold = now.getTime() - STUCK_DAY * DAY_MS;
  return db
    .select()
    .from(pathRecords)
    .where(isNull(pathRecords.closedAt))
    .all()
    .filter((r) => r.kind === "karar" || Date.parse(r.createdAt) >= threshold)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(pathRecord);
}

function stageFind(db: Data, project: string, order: number) {
  const a = db
    .select()
    .from(stages)
    .where(and(eq(stages.project, project), eq(stages.position, order)))
    .get();
  if (!a) throw new PathError(`Aşama yok: ${project} ${order}`);
  return a;
}

function entryFind(db: Data, project: string, stageOrder: number, entryOrder: number) {
  const a = stageFind(db, project, stageOrder);
  const m = db
    .select()
    .from(stageItems)
    .where(and(eq(stageItems.stage, a.id), eq(stageItems.position, entryOrder)))
    .get();
  if (!m) throw new PathError(`Madde yok: ${project} ${stageOrder}.${entryOrder}`);
  return { a, m };
}

/** Aşamayı bitirir; ardından başka süren aşama yoksa sıradaki ilk 'sirada' aşamayı başlatır. */
function stageFinish(db: Data, a: typeof stages.$inferSelect, iso: string): void {
  db.update(stages)
    .set({ status: "bitti", doneAt: iso, lastActivityAt: iso })
    .where(eq(stages.id, a.id))
    .run();
  const all = db
    .select()
    .from(stages)
    .where(eq(stages.project, a.project))
    .orderBy(asc(stages.position))
    .all();
  if (all.some((x) => x.id !== a.id && x.status === "suruyor")) return;
  const next = all.find((x) => x.position > a.position && x.status === "sirada");
  if (next)
    db.update(stages)
      .set({ status: "suruyor", startedAt: next.startedAt ?? iso, lastActivityAt: iso })
      .where(eq(stages.id, next.id))
      .run();
}

export function entryClose(
  db: Db,
  project: string,
  stageOrder: number,
  entryOrder: number,
  o: { isNo?: number; now?: Date } = {},
): void {
  const iso = (o.now ?? new Date()).toISOString();
  db.transaction((tx) => {
    const { a, m } = entryFind(tx, project, stageOrder, entryOrder);
    if (m.closed !== 1)
      tx.update(stageItems)
        .set({ closed: 1, doneAt: iso, taskNo: o.isNo ?? m.taskNo })
        .where(eq(stageItems.id, m.id))
        .run();
    else if (o.isNo !== undefined)
      tx.update(stageItems).set({ taskNo: o.isNo }).where(eq(stageItems.id, m.id)).run();
    tx.update(stages).set({ lastActivityAt: iso }).where(eq(stages.id, a.id)).run();
    const open = tx
      .select()
      .from(stageItems)
      .where(and(eq(stageItems.stage, a.id), eq(stageItems.closed, 0)))
      .all();
    if (open.length === 0 && a.status !== "bitti") stageFinish(tx, a, iso);
  });
}

export function entryOpen(db: Db, project: string, stageOrder: number, entryOrder: number): void {
  const iso = new Date().toISOString();
  db.transaction((tx) => {
    const { a, m } = entryFind(tx, project, stageOrder, entryOrder);
    tx.update(stageItems).set({ closed: 0, doneAt: null }).where(eq(stageItems.id, m.id)).run();
    // Biten aşamanın maddesi yeniden açılırsa aşama sürüyor sayılır.
    tx.update(stages)
      .set(
        a.status === "bitti"
          ? { status: "suruyor" as const, doneAt: null, lastActivityAt: iso }
          : { lastActivityAt: iso },
      )
      .where(eq(stages.id, a.id))
      .run();
  });
}

export function stageMove(
  db: Db,
  project: string,
  order: number,
  action: "basla" | "beklet" | "bitir",
  now: Date = new Date(),
): { warning?: string } {
  const iso = now.toISOString();
  return db.transaction((tx) => {
    const a = stageFind(tx, project, order);
    if (action === "basla") {
      tx.update(stages)
        .set({
          status: "suruyor",
          startedAt: a.startedAt ?? iso,
          doneAt: null,
          lastActivityAt: iso,
        })
        .where(eq(stages.id, a.id))
        .run();
      return {};
    }
    if (action === "beklet") {
      tx.update(stages)
        .set({ status: "beklemede", lastActivityAt: iso })
        .where(eq(stages.id, a.id))
        .run();
      return {};
    }
    const open = tx
      .select()
      .from(stageItems)
      .where(and(eq(stageItems.stage, a.id), eq(stageItems.closed, 0)))
      .all().length;
    stageFinish(tx, a, iso);
    return open ? { warning: `${open} açık madde varken aşama bitirildi.` } : {};
  });
}

export function pathRecordAdd(
  db: Db,
  k: {
    project: string;
    kind: "takildi" | "karar";
    text: string;
    asamaSira?: number;
    kaynak?: string;
    now?: Date;
  },
): string {
  const text = k.text.replace(/\s+/g, " ").trim();
  if (!text) throw new PathError("Metin boş olamaz.");
  if (!db.select().from(pathTargets).where(eq(pathTargets.project, k.project)).get())
    throw new PathError(`Yol haritası yok: ${k.project}`);
  const prefix = `${k.project}:k`;
  const lastNo = db
    .select({ id: pathRecords.id })
    .from(pathRecords)
    .where(eq(pathRecords.project, k.project))
    .all()
    .map((r) => (r.id.startsWith(prefix) ? Number(r.id.slice(prefix.length)) : 0))
    .reduce((a, b) => (Number.isFinite(b) && b > a ? b : a), 0);
  const id = `${prefix}${lastNo + 1}`;
  db.insert(pathRecords)
    .values({
      id,
      project: k.project,
      stagePosition: k.asamaSira ?? null,
      kind: k.kind,
      text: text,
      source: k.kaynak ?? null,
      createdAt: (k.now ?? new Date()).toISOString(),
    })
    .run();
  return id;
}

export function pathRecordClose(db: Db, id: string, now: Date = new Date()): void {
  const r = db
    .update(pathRecords)
    .set({ closedAt: now.toISOString() })
    .where(and(eq(pathRecords.id, id), isNull(pathRecords.closedAt)))
    .run();
  if (r.changes === 0) {
    if (!db.select().from(pathRecords).where(eq(pathRecords.id, id)).get())
      throw new PathError(`Kayıt yok: ${id}`);
  }
}
