import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDatabase, todoFind, todos, type Db } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { separateArgument, todoCommand } from "./todo-command";

let db: Db;
let close: () => void;
const now = new Date(2026, 10, 14, 12);

beforeEach(() => {
  const o = openDatabase({ path: ":memory:", migrationsFolder: defaultMigrationsFolder() });
  db = o.db;
  close = () => o.sqlite.close();
  db.delete(todos).run();
});
afterEach(() => close());

const run = (...a: string[]) => todoCommand(db, a, now);

describe("yapilacak komutu", () => {
  it("ekle → liste → tasi → bitti", () => {
    expect(run("ekle", "CV", "güncelle", "--proje", "kişisel", "--not", "PDF")).toBe(
      "Added: #1 CV güncelle → To do",
    );
    run("ekle", "Site kararları", "--proje", "cad-projesi", "--tarih", "2026-11-20");
    expect(run("tasi", "2", "Sürüyor")).toBe("#2 Site kararları → In progress");
    const list = run("liste");
    expect(list).toContain("To do (1)\n  #1 CV güncelle  [Kişisel]\n      PDF");
    expect(list).toContain("In progress (1)\n  #2 Site kararları  [Cad projesi · 2026-11-20]");
    expect(list).toContain("Waiting (0)\n  —");
    expect(run("bitti", "#1")).toBe("#1 CV güncelle → Done");
    expect(todoFind(db, "1")?.doneAt).not.toBeNull();
    expect(run("liste", "--proje", "cad-projesi")).not.toContain("CV");
  });

  it("eski bitenler listede katlı, --hepsi ile görünür", () => {
    run("ekle", "Eski iş", "--sutun", "yapildi");
    db.update(todos)
      .set({ doneAt: new Date(2026, 9, 1).toISOString() })
      .run();
    expect(run("liste")).toContain("Done (1)\n  —\n  … 1 old cards folded (--all)");
    expect(run("liste", "--hepsi")).toContain("#1 Eski iş");
  });

  it("--sira ile yer, duzelt ve sil", () => {
    run("ekle", "A");
    run("ekle", "B");
    run("ekle", "C", "--sutun", "bekliyor");
    run("tasi", "3", "yapilacak", "--sira", "3");
    expect(run("liste")).toContain("To do (3)\n  #2 B\n  #1 A\n  #3 C");
    expect(run("duzelt", "1", "--baslik", "A2", "--tarih", "2026-11-18")).toBe(
      "Edited: #1 A2",
    );
    expect(run("duzelt", "1", "--tarih", "-")).toBe("Edited: #1 A2");
    expect(todoFind(db, "1")?.date).toBeNull();
    expect(run("sil", "2")).toBe("Deleted: #2 B");
  });

  it("hatalı girdiler anlaşılır hata verir", () => {
    expect(() => run("ekle")).toThrow(/Başlık boş/);
    expect(() => run("tasi", "9", "yapildi")).toThrow(/#9 not found/);
    run("ekle", "A");
    expect(() => run("tasi", "1", "bitti")).toThrow(/column must be one of/);
    expect(() => run("tasi", "1", "yapildi", "--sira", "0")).toThrow(/--position/);
    expect(() => separateArgument(["--not"])).toThrow(/Value missing/);
    expect(run("bilinmeyen")).toContain("todo add");
  });
});

describe("yapilacak CLI (uçtan uca)", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("bin betiği DB_PATH'teki veritabanını kurar ve yazar", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-yapilacak-"));
    // Yollar testin kendisinden: ekip terminalinin ortamı (WORKTREE_DIR, LOG_DIR …) ve worktree'de
    // .env olmayabilir; düz PowerShell'den koşan teslim de geçmeli (dil geçişi #142).
    const env = {
      ...process.env,
      WORKSPACE_ROOT: dir,
      DB_PATH: join(dir, "ws.db"),
      WORKTREE_DIR: join(dir, "worktrees"),
      LOG_DIR: join(dir, "logs"),
    };
    const cli = resolve(import.meta.dirname, "cli/todo.ts");
    const tsx = resolve(import.meta.dirname, "../../../node_modules/tsx/dist/cli.mjs");
    const run = (...a: string[]) =>
      execFileSync(process.execPath, [tsx, cli, ...a], {
        env,
        encoding: "utf8",
        windowsHide: true,
      });
    // Numara göçteki tohum satırlarına bağlı (açık kaynak kopyasında tohum yok): yalnız biçim.
    const added = run("ekle", "Uçtan uca", "--proje", "workspace");
    expect(added).toMatch(/^Added: #\d+ Uçtan uca/);
    const no = added.match(/#(\d+)/)![1];
    expect(run("liste")).toContain(`#${no} Uçtan uca`);
  }, 30_000);
});
