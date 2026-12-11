import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TEAM_ACTIVITY_KEY } from "@workspace/shared";
import { openDatabase, type Db } from "./client";
import { defaultMigrationsFolder } from "./migrations";
import { writeSetting } from "./settings";
import { getTeamActivity, setTeamActivity } from "./queue";

let dir: string;
let db: Db;
let close: () => void;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "activity-"));
  const o = openDatabase({ path: join(dir, "t.db"), migrationsFolder: defaultMigrationsFolder() });
  db = o.db;
  close = () => o.sqlite.close();
});
afterEach(() => {
  close();
  rmSync(dir, { recursive: true, force: true });
});

describe("team.activity eski alan adları (alan 12)", () => {
  const old = {
    guncellendi: "2026-12-04T10:00:00.000Z",
    uyeler: {
      calisan1: {
        acik: true,
        calisiyor: true,
        sonCikti: null,
        eylem: { tur: "yaziyor", ayrinti: "x", zaman: "2026-12-04T10:00:00.000Z" },
        sonTeslim: "z",
        baglam: 120000,
        baglamSeviye: "normal",
        adimlar: [
          { id: "1", tur: "dosya", metin: "a.ts", arti: 2, eksi: 1, bitti: true, zaman: "z" },
        ],
        is: { baslik: "T", proje: "p", zaman: "z" },
        yapilacak: {
          suren: "x",
          zaman: "z",
          tamam: 1,
          toplam: 2,
          maddeler: [{ metin: "m", durum: "bitti" }],
        },
        arkaKomutlar: [{ id: "b", ad: "n", komut: "npm", zaman: "z" }],
      },
    },
    mesajlar: [{ kimden: "a", kime: "b", zaman: "z", ozet: "o" }],
  };

  it("eski biçimli kayıt yeni alan adlarıyla okunur", () => {
    writeSetting(db, TEAM_ACTIVITY_KEY, JSON.stringify(old));
    const a = getTeamActivity(db)!;
    expect(a.updated).toBe(old.guncellendi);
    const m = a.members.calisan1!;
    expect(m.open).toBe(true);
    expect(m.running).toBe(true);
    expect(m.action).toMatchObject({ kind: "yaziyor", detail: "x" });
    expect(m.context).toBe(120000);
    expect(m.steps![0]).toMatchObject({
      kind: "dosya",
      text: "a.ts",
      added: 2,
      removed: 1,
      done: true,
    });
    expect(m.task).toMatchObject({ title: "T", project: "p" });
    expect(m.todo).toMatchObject({ complete: 1, total: 2 });
    expect(m.backgroundCommands![0]).toMatchObject({ name: "n", command: "npm" });
    expect(a.messages![0]).toMatchObject({ sender: "a", recipient: "b", summary: "o" });
  });

  it("yeni biçimde yazılır ve aynen geri okunur", () => {
    writeSetting(db, TEAM_ACTIVITY_KEY, JSON.stringify(old));
    const a = getTeamActivity(db)!;
    setTeamActivity(db, a);
    expect(getTeamActivity(db)).toEqual(a);
  });
});
