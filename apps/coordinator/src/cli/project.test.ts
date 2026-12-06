import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase, projects } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { nameOrAdd, removeFromTeamStatus } from "./project";

describe("ekipDurumundanKaldir", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("yalnız o projenin oturum ve main kaydını siler", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-ekip-"));
    const read = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"));
    writeFileSync(
      join(dir, "oturumlar.json"),
      JSON.stringify({
        koordinator: "a",
        "koordinator@eski-oyun": "b",
        "koordinator@oyun-projesi": "c",
      }),
    );
    writeFileSync(
      join(dir, "farkindalik.json"),
      JSON.stringify({ kalici: { mainler: { "eski-oyun": "x", "oyun-projesi": "y" } } }),
    );
    expect(removeFromTeamStatus(dir, "eski-oyun")).toEqual([
      "oturumlar.json",
      "farkindalik.json",
    ]);
    expect(read("oturumlar.json")).toEqual({
      koordinator: "a",
      "koordinator@oyun-projesi": "c",
    });
    expect(read("farkindalik.json").kalici.mainler).toEqual({ "oyun-projesi": "y" });
    expect(removeFromTeamStatus(dir, "eski-oyun")).toEqual([]);
  });
});

describe("adVeyaEkle", () => {
  let dir: string;
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("var olan depoyu ekler, adını değiştirir; slug ve klasör aynı kalır", () => {
    dir = mkdtempSync(join(tmpdir(), "ws-proje-"));
    mkdirSync(join(dir, "projeler", "stake-oyun", ".git"), { recursive: true });
    mkdirSync(join(dir, "projeler", "bos"), { recursive: true });
    const { db, sqlite } = openDatabase({
      path: join(dir, "t.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    try {
      expect(nameOrAdd(db, ["ekle", "stake-oyun", " Pebblepop "], dir).kod).toBe(0);
      expect(nameOrAdd(db, ["ekle", "stake-oyun", "X"], dir).kod).toBe(1);
      expect(nameOrAdd(db, ["ekle", "bos", "Bos"], dir).mesaj).toMatch(/Not a git repository/);
      expect(nameOrAdd(db, ["ekle", "Kötü Slug", "X"], dir).kod).toBe(1);
      expect(nameOrAdd(db, ["ad", "yok", "X"], dir).kod).toBe(1);
      expect(nameOrAdd(db, ["ad", "stake-oyun", ""], dir).kod).toBe(1);
      expect(nameOrAdd(db, ["ad", "stake-oyun", "Pebble Pop"], dir).kod).toBe(0);
      const l = db.select().from(projects).all();
      expect(l.map((p) => [p.slug, p.name, p.repoPath, p.category])).toEqual([
        ["stake-oyun", "Pebble Pop", join(dir, "projeler", "stake-oyun"), "aktif"],
      ]);
    } finally {
      sqlite.close();
    }
  });
});
