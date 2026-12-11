// Yapılacaklar panosu veri işlemleri (2026-11-14). Web API'si ve koordinatörün `yapilacak` komutu
// aynı işlevleri kullanır. Sıra ondalıktır: araya bırakmada iki komşunun ortası; değerler aşırı
// sıkışınca sütun 1000'lik adımlarla yeniden numaralanır.
import { asc, desc, eq, sql } from "drizzle-orm";
import {
  TODO_TITLE_MAX,
  TODO_NOT_MAX,
  orderBetween,
  dayValid,
  projectLabelResolve,
  type TodoColumn,
} from "@workspace/shared";
import type { Db } from "./client";
import { todos, type Todo } from "./schema";

export interface TodoInput {
  title: string;
  note?: string | null | undefined;
  project?: string | null | undefined;
  date?: string | null | undefined;
  column?: TodoColumn | undefined;
  /** Sütunun sonuna ekle (varsayılan: başına). */
  atEnd?: boolean;
}

export interface TodoCorrection {
  title?: string | undefined;
  note?: string | null | undefined;
  project?: string | null | undefined;
  date?: string | null | undefined;
}

export class TodoError extends Error {}

function cleanTitle(title: string): string {
  const s = title.replace(/\s+/g, " ").trim();
  if (!s) throw new TodoError("Başlık boş olamaz.");
  if (s.length > TODO_TITLE_MAX) throw new TodoError(`Başlık en çok ${TODO_TITLE_MAX} karakter.`);
  return s;
}

function cleanNot(note: string | null | undefined): string | null {
  const s = note?.trim() ?? "";
  if (s.length > TODO_NOT_MAX) throw new TodoError(`Not en çok ${TODO_NOT_MAX} karakter.`);
  return s || null;
}

function cleanDate(date: string | null | undefined): string | null {
  const s = date?.trim() ?? "";
  if (!s) return null;
  if (!dayValid(s)) throw new TodoError("Tarih YYYY-MM-DD biçiminde olmalı.");
  return s;
}

/** Bütün kartlar: sütun sırasıyla, sütun içinde sıraya göre. */
export function todoList(db: Db): Todo[] {
  return db.select().from(todos).orderBy(asc(todos.position)).all();
}

/** Kartı kimliği ya da kısa numarasıyla bulur ("3", "#3"). */
export function todoFind(db: Db, key: string): Todo | undefined {
  const no = /^#?(\d+)$/.exec(key.trim())?.[1];
  return no
    ? db
        .select()
        .from(todos)
        .where(eq(todos.no, Number(no)))
        .get()
    : db.select().from(todos).where(eq(todos.id, key)).get();
}

/** Canlı akış imzası: kart sayısı + son değişiklik. */
export function todoSignature(db: Db): string {
  const r = db
    .select({ n: sql<number>`count(*)`, son: sql<string | null>`max(${todos.updatedAt})` })
    .from(todos)
    .get();
  return `${r?.n ?? 0}:${r?.son ?? ""}`;
}

function columnCards(db: Pick<Db, "select">, column: TodoColumn): Todo[] {
  return db.select().from(todos).where(eq(todos.column, column)).orderBy(asc(todos.position)).all();
}

export function todoAdd(db: Db, g: TodoInput): Todo {
  const title = cleanTitle(g.title);
  const note = cleanNot(g.note);
  const date = cleanDate(g.date);
  const project = projectLabelResolve(g.project);
  const column = g.column ?? "yapilacak";
  return db.transaction((tx) => {
    const limit = tx
      .select({ sira: todos.position })
      .from(todos)
      .where(eq(todos.column, column))
      .orderBy(g.atEnd ? desc(todos.position) : asc(todos.position))
      .get()?.sira;
    const order =
      limit === undefined ? 1000 : g.atEnd ? orderBetween(limit, null) : orderBetween(null, limit);
    const no =
      (tx
        .select({ n: sql<number>`max(${todos.no})` })
        .from(todos)
        .get()?.n ?? 0) + 1;
    const time = new Date().toISOString();
    return tx
      .insert(todos)
      .values({
        no,
        title: title,
        note: note,
        project: project,
        date: date,
        column: column,
        position: order,
        doneAt: column === "yapildi" ? time : null,
        createdAt: time,
        updatedAt: time,
      })
      .returning()
      .get();
  });
}

/**
 * Kartı sütuna taşır; `konum` hedef sütundaki 0 tabanlı yer (kartın kendisi sayılmaz), verilmezse
 * en üst. Yapıldı'ya girişte `bitti` yazılır, çıkışta silinir.
 */
export function todoMove(db: Db, id: string, column: TodoColumn, location = 0): Todo {
  return db.transaction((tx) => {
    const card = tx.select().from(todos).where(eq(todos.id, id)).get();
    if (!card) throw new TodoError("Kart bulunamadı.");
    let others = columnCards(tx, column).filter((k) => k.id !== id);
    const place = Math.max(0, Math.min(Math.trunc(location), others.length));
    let previous = others[place - 1]?.position ?? null;
    let next = others[place]?.position ?? null;
    // Ondalık incelince sütunu yeniden numarala (kart sırası değişmez).
    if (previous !== null && next !== null && next - previous < 1e-6) {
      others = others.map((k, i) => ({ ...k, sira: (i + 1) * 1000 }));
      for (const k of others)
        tx.update(todos).set({ position: k.position }).where(eq(todos.id, k.id)).run();
      previous = others[place - 1]?.position ?? null;
      next = others[place]?.position ?? null;
    }
    const time = new Date().toISOString();
    const done = column === "yapildi" ? (card.column === "yapildi" ? card.doneAt : time) : null;
    return tx
      .update(todos)
      .set({
        column: column,
        position: orderBetween(previous, next),
        doneAt: done,
        updatedAt: time,
      })
      .where(eq(todos.id, id))
      .returning()
      .get();
  });
}

export function todoFix(db: Db, id: string, d: TodoCorrection): Todo {
  const set: Partial<Todo> = { updatedAt: new Date().toISOString() };
  if (d.title !== undefined) set.title = cleanTitle(d.title);
  if (d.note !== undefined) set.note = cleanNot(d.note);
  if (d.date !== undefined) set.date = cleanDate(d.date);
  if (d.project !== undefined) set.project = projectLabelResolve(d.project);
  const r = db.update(todos).set(set).where(eq(todos.id, id)).returning().get();
  if (!r) throw new TodoError("Kart bulunamadı.");
  return r;
}

export function todoDelete(db: Db, id: string): boolean {
  return db.delete(todos).where(eq(todos.id, id)).run().changes > 0;
}
