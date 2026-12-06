import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, type Db } from "./client";
import { exampleMigrationsFolder } from "./migrations";
import { todos } from "./schema";
import {
  TodoError,
  todoFind,
  todoFix,
  todoAdd,
  todoSignature,
  todoList,
  todoDelete,
  todoMove,
} from "./yapilacak";

let db: Db;
let close: () => void;

beforeEach(() => {
  const o = openDatabase({ path: ":memory:", migrationsFolder: exampleMigrationsFolder() });
  db = o.db;
  close = () => o.sqlite.close();
});
afterEach(() => close());

const column = (s: string) =>
  todoList(db)
    .filter((k) => k.column === s)
    .map((k) => k.title);

describe("başlangıç verisi (örnek göç, test-fixtures)", () => {
  it("11 kart: 10 Yapılacak, 1 Bekliyor", () => {
    const all = todoList(db);
    expect(all).toHaveLength(11);
    expect(column("yapilacak")).toHaveLength(10);
    expect(column("bekliyor")).toEqual(["İtiraz dilekçesi"]);
    expect(todoFind(db, "11")?.note).toBe("Kurum incelemesi");
    expect(todoFind(db, "#1")?.project).toBe("cad-projesi");
    expect(new Set(all.map((k) => k.no)).size).toBe(11);
  });
});

describe("yapilacak", () => {
  beforeEach(() => {
    db.delete(todos).run();
  });

  it("ekle: başa koyar, numara artar, etiketi slug'a çevirir", () => {
    const a = todoAdd(db, { title: "  Birinci  ", project: "Kişisel" });
    const b = todoAdd(db, { title: "İkinci", note: " kısa not ", date: "2026-11-20" });
    expect(a.no).toBe(1);
    expect(b.no).toBe(2);
    expect(a.title).toBe("Birinci");
    expect(a.project).toBe("kisisel");
    expect(b.note).toBe("kısa not");
    expect(column("yapilacak")).toEqual(["İkinci", "Birinci"]);
    todoAdd(db, { title: "Sonda", atEnd: true });
    expect(column("yapilacak").at(-1)).toBe("Sonda");
  });

  it("ekle: geçersiz girdiyi reddeder", () => {
    expect(() => todoAdd(db, { title: "   " })).toThrow(TodoError);
    expect(() => todoAdd(db, { title: "x", date: "2026-13-01" })).toThrow(/YYYY-MM-DD/);
    expect(() => todoAdd(db, { title: "x".repeat(201) })).toThrow(TodoError);
  });

  it("taşı: istenen yere bırakır, Yapıldı'da bitti yazar ve çıkınca siler", () => {
    const a = todoAdd(db, { title: "A", atEnd: true });
    todoAdd(db, { title: "B", atEnd: true });
    todoAdd(db, { title: "C", atEnd: true });
    todoMove(db, a.id, "yapilacak", 2);
    expect(column("yapilacak")).toEqual(["B", "C", "A"]);
    todoMove(db, a.id, "yapilacak", 1);
    expect(column("yapilacak")).toEqual(["B", "A", "C"]);

    const done = todoMove(db, a.id, "yapildi");
    expect(done.doneAt).not.toBeNull();
    expect(column("yapildi")).toEqual(["A"]);
    // Yapıldı içinde yer değiştirmek bitiş anını korur.
    expect(todoMove(db, a.id, "yapildi", 0).doneAt).toBe(done.doneAt);
    expect(todoMove(db, a.id, "suruyor").doneAt).toBeNull();
  });

  it("taşı: art arda araya bırakmada sıra bozulmaz (yeniden numaralama)", () => {
    const a = todoAdd(db, { title: "A", atEnd: true });
    const b = todoAdd(db, { title: "B", atEnd: true });
    const c = todoAdd(db, { title: "C", atEnd: true });
    for (let i = 0; i < 60; i++) {
      todoMove(db, i % 2 ? b.id : c.id, "yapilacak", 1);
    }
    expect(column("yapilacak")).toHaveLength(3);
    expect(column("yapilacak")[0]).toBe("A");
    expect(todoFind(db, String(a.no))?.column).toBe("yapilacak");
  });

  it("düzelt ve sil; imza değişir", () => {
    const a = todoAdd(db, { title: "A" });
    const first = todoSignature(db);
    const d = todoFix(db, a.id, { title: "A2", note: "", date: null, project: "cad-projesi" });
    expect(d).toMatchObject({ title: "A2", note: null, date: null, project: "cad-projesi" });
    expect(todoDelete(db, a.id)).toBe(true);
    expect(todoDelete(db, a.id)).toBe(false);
    expect(todoSignature(db)).not.toBe(first);
    expect(() => todoMove(db, a.id, "yapildi")).toThrow(/bulunamadı/);
  });
});
