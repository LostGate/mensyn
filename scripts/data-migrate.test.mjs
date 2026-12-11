import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { migrateDown, migrateUp, plan } from "./data-migrate.mjs";

const roots = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

const write = (p, text) => {
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, text);
};

/** `<geçici>\data` altında eski adlı örnek veri. */
function sampleData() {
  const base = mkdtempSync(join(tmpdir(), "veri-tasima-"));
  roots.push(base);
  const data = join(base, "data");
  write(join(data, "team", "is-defteri.json"), '{"isler":[]}');
  write(join(data, "team", "calisan1.ayarlar.json"), "{}");
  write(join(data, "team", "calisan1.olaylar.ndjson"), "a\nb\n");
  write(join(data, "team", "calisan1.md"), "prompt");
  write(join(data, "team", "ayarlar.json"), "{}");
  write(join(data, "team", "notlar", "x.md"), "not");
  // kanca dosyaları dokunulmaz
  write(join(data, "team", "oturum-kancasi.mjs"), 'import "./session-hook.mjs";\n');
  write(join(data, "team", "olay-kancasi.mjs"), 'import "./event-hook.mjs";\n');
  write(join(data, "team", "is-sahibi-kancasi.mjs"), 'import "./task-owner-hook.mjs";\n');
  write(join(data, "coordinator", "sohbet-ozeti.md"), "ozet");
  write(join(data, "coordinator", "arsiv", "genel.jsonl"), "{}\n");
  write(join(data, "cache", "token-kullanimi.json"), "{}");
  write(join(data, "claude-versions", "kotu-0.3.1.json"), "{}");
  write(join(data, "claude-versions", "durum.json"), "{}");
  write(join(data, "logs", "guncelleme.log"), "log");
  write(join(data, "logs", "site-onizleme-4401.log.err"), "err");
  write(join(data, "references", "arayuz", "k", "NEDEN.md"), "n");
  write(join(data, "push-anahtar.json"), "{}");
  // bilgi deposu bu taşımaya girmez
  write(join(data, "knowledge", "rules", "ekip", "ortak.md"), "kural");
  return data;
}

/** Ağaç özeti (yol → içerik), yedek ve manifest klasörleri hariç. */
function tree(data) {
  const out = {};
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const rel = relative(data, p).split(sep).join("/");
      if (
        rel === "backups" ||
        rel === "migrations" ||
        rel.startsWith("backups/") ||
        rel.startsWith("migrations/")
      )
        continue;
      if (e.isDirectory()) {
        out[rel + "/"] = "";
        walk(p);
      } else out[rel] = readFileSync(p, "utf8");
    }
  };
  walk(data);
  return out;
}

describe("data-migrate", () => {
  it("dry-run hiçbir şey yazmaz", () => {
    const data = sampleData();
    const before = tree(data);
    const r = migrateUp(data, { dryRun: true });
    expect(r.moves.length).toBeGreaterThan(10);
    expect(r.manifest).toBeNull();
    expect(tree(data)).toEqual(before);
    expect(existsSync(join(data, "migrations"))).toBe(false);
    expect(existsSync(join(data, "backups"))).toBe(false);
  });

  it("taşır, yedekler, ikinci çalıştırma bir şey yapmaz, --down birebir geri alır", () => {
    const data = sampleData();
    const before = tree(data);
    const up = migrateUp(data, { now: new Date("2026-12-04T10:00:00Z") });
    expect(up.manifest).toMatch(/data-migrate-20261204-100000\.json$/);
    const t = tree(data);
    expect(t["team/task-ledger.json"]).toBe('{"isler":[]}');
    expect(t["team/calisan1.settings.json"]).toBe("{}");
    expect(t["team/calisan1.events.ndjson"]).toBe("a\nb\n");
    expect(t["team/settings.json"]).toBe("{}");
    expect(t["team/notes/x.md"]).toBe("not");
    expect(t["coordinator/archive/genel.jsonl"]).toBe("{}\n");
    expect(t["claude-versions/bad-0.3.1.json"]).toBe("{}");
    expect(t["logs/site-preview-4401.log.err"]).toBe("err");
    expect(t["references/ui/k/NEDEN.md"]).toBe("n");
    expect(t["push-keys.json"]).toBe("{}");
    expect(t["team/is-defteri.json"]).toBeUndefined();
    // rol istemi ve kancalar yerinde
    expect(t["team/calisan1.md"]).toBe("prompt");
    for (const h of ["oturum-kancasi.mjs", "olay-kancasi.mjs", "is-sahibi-kancasi.mjs"])
      expect(t[`team/${h}`]).toContain("import");
    // bilgi deposu dokunulmadı
    expect(t["knowledge/rules/ekip/ortak.md"]).toBe("kural");
    // dosyalar yedeklendi, klasörler kopyalanmadı
    const backup = join(data, "backups", "data-migrate-20261204-100000");
    expect(readFileSync(join(backup, "team", "is-defteri.json"), "utf8")).toBe('{"isler":[]}');
    expect(existsSync(join(backup, "team", "notlar"))).toBe(false);
    // ikinci çalıştırma: bir şey yok, yeni manifest yok
    const again = migrateUp(data, { now: new Date("2026-12-04T10:05:00Z") });
    expect(again.moves).toEqual([]);
    expect(again.manifest).toBeNull();
    expect(readdirSync(join(data, "migrations")).filter((f) => f.endsWith(".json"))).toHaveLength(
      1,
    );
    // göç bitti işareti: bundan sonra ikisi de yoksa yeni ad
    expect(existsSync(join(data, "migrations", "data-migrate.done"))).toBe(true);
    // geri alma
    const down = migrateDown(data, up.manifest);
    expect(existsSync(join(data, "migrations", "data-migrate.done"))).toBe(false);
    expect(down.skipped).toEqual([]);
    expect(tree(data)).toEqual(before);
    // geri almayı tekrarlamak zararsız
    expect(migrateDown(data, up.manifest).reverted).toEqual([]);
    expect(tree(data)).toEqual(before);
  });

  it("eski ve yeni ad birlikte varsa atlar, hiçbirini ezmez", () => {
    const data = sampleData();
    write(join(data, "team", "task-ledger.json"), "yeni");
    write(join(data, "logs", "update.log"), "yeni log");
    const r = migrateUp(data, { now: new Date("2026-12-04T11:00:00Z") });
    expect(r.skipped.map((s) => s.key).sort()).toEqual([
      "veri/ekip/is-defteri.json",
      "veri/logs/guncelleme.log",
    ]);
    expect(readFileSync(join(data, "team", "task-ledger.json"), "utf8")).toBe("yeni");
    expect(readFileSync(join(data, "team", "is-defteri.json"), "utf8")).toBe('{"isler":[]}');
    expect(readFileSync(join(data, "logs", "update.log"), "utf8")).toBe("yeni log");
    expect(existsSync(join(data, "team", "settings.json"))).toBe(true);
  });

  it("boş klasörde ve yeni adlıda plan boş", () => {
    const base = mkdtempSync(join(tmpdir(), "veri-tasima-"));
    roots.push(base);
    const data = join(base, "data");
    mkdirSync(join(data, "team"), { recursive: true });
    write(join(data, "team", "task-ledger.json"), "x");
    expect(plan(data).filter((p) => p.status !== "missing")).toEqual([]);
    expect(statSync(data).isDirectory()).toBe(true);
  });
});
