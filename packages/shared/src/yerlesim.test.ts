import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { teamPaths } from "./team-paths";
import {
  FOLDERS,
  keyedResolve,
  MEMORY_FILES,
  isMemoryPath,
  registeredPathResolve,
  memoryPath,
  memoryPathspecs,
  projectPlaceResolve,
  movingMappings,
  dataPlaceResolve,
  placeResolve,
  patternMatch,
  stateFile,
  logFile,
  envFileFor,
  envFileCandidates,
  logicalSystemDir,
  enabledPlugins,
  ruleLayers,
  layeredRuleFile,
  LOCK_FILE,
} from "./yerlesim.mjs";

const folders: string[] = [];
afterEach(() => {
  for (const k of folders.splice(0)) rmSync(k, { recursive: true, force: true });
});

/** Geçici kök; `yollar` göreli klasörler (dosya ise `.md`/`.json` uzantılı). */
function root(paths: string[]): string {
  const k = mkdtempSync(join(tmpdir(), "yerlesim-"));
  folders.push(k);
  for (const y of paths) {
    const p = join(k, y);
    if (/\.(md|json|jsonl)$/.test(y)) {
      mkdirSync(join(p, ".."), { recursive: true });
      writeFileSync(p, "x");
    } else mkdirSync(p, { recursive: true });
  }
  return k;
}

describe("yerCoz: eski ve yeni düzen", () => {
  it("eski düzende eski adlar", () => {
    const k = root(["veri/gecici", "veri/beyin/kurallar/is-turleri", "veri/referanslar/cita"]);
    expect(placeResolve(k, "veri", "gecici")).toBe(join(k, "veri", "gecici"));
    expect(placeResolve(k, "veri\\beyin\\kurallar\\is-turleri")).toBe(
      join(k, "veri", "beyin", "kurallar", "is-turleri"),
    );
    expect(placeResolve(k, "veri", "referanslar", "cita")).toBe(
      join(k, "veri", "referanslar", "cita"),
    );
    // eşlemede olmayan parça aynen
    expect(placeResolve(k, "veri", "logs", "a.log")).toBe(join(k, "veri", "logs", "a.log"));
  });

  it("yeni düzende yeni adlar", () => {
    const k = root(["data/temp", "data/knowledge/rules/playbooks", "data/references/bars"]);
    expect(placeResolve(k, "veri", "gecici")).toBe(join(k, "data", "temp"));
    expect(placeResolve(k, "veri", "beyin", "kurallar", "is-turleri")).toBe(
      join(k, "data", "knowledge", "rules", "playbooks"),
    );
    expect(placeResolve(k, "veri", "referanslar", "cita", "arayuz.md")).toBe(
      join(k, "data", "references", "bars", "arayuz.md"),
    );
  });

  it("ikisi de yoksa düzene göre: data varsa yeni, yoksa eski", () => {
    const newValue = root(["data"]);
    expect(placeResolve(newValue, "veri", "ekip")).toBe(join(newValue, "data", "team"));
    const old = root(["veri"]);
    expect(placeResolve(old, "veri", "ekip")).toBe(join(old, "veri", "ekip"));
    const empty = root([]);
    expect(placeResolve(empty, "veri", "ekip")).toBe(join(empty, "veri", "ekip"));
  });

  it("kök depolar ve worktree klasörü iki düzende (ikinci geçiş)", () => {
    const newValue = root(["projects/x", ".worktrees", "system", "data", "backup"]);
    expect(placeResolve(newValue, "projeler", "x")).toBe(join(newValue, "projects", "x"));
    expect(placeResolve(newValue, ".calisma")).toBe(join(newValue, ".worktrees"));
    expect(placeResolve(newValue, "sistem")).toBe(join(newValue, "system"));
    expect(placeResolve(newValue, "depo")).toBe(join(newValue, "backup"));
    const old = root(["projeler/x", ".calisma", "sistem", "data", "depo"]);
    expect(placeResolve(old, "projeler", "x")).toBe(join(old, "projeler", "x"));
    expect(placeResolve(old, ".calisma")).toBe(join(old, ".calisma"));
    expect(placeResolve(old, "sistem")).toBe(join(old, "sistem"));
    expect(placeResolve(old, "depo")).toBe(join(old, "depo"));
  });

  it("hafıza klasörü ve dosyaları iki düzende", () => {
    const k = root(["data", "a/.memory/status.md", "b/.hafiza/durum.md", "c"]);
    expect(memoryPath(join(k, "a"), MEMORY_FILES.status)).toBe(
      join(k, "a", ".memory", "status.md"),
    );
    expect(memoryPath(join(k, "b"), MEMORY_FILES.status)).toBe(join(k, "b", ".hafiza", "durum.md"));
    expect(memoryPath(join(k, "b"))).toBe(join(k, "b", ".hafiza"));
    expect(memoryPath(join(k, "c"), MEMORY_FILES.decisions)).toBe(
      join(k, "c", ".memory", "decisions.md"),
    );
    expect(projectPlaceResolve(join(k, "b"), [".hafiza", "durum.md"], { kok: k })).toBe(
      join(k, "b", ".hafiza", "durum.md"),
    );
    expect(projectPlaceResolve(join(k, "a"), [".hafiza", "durum.md"], { kok: k })).toBe(
      join(k, "a", ".memory", "status.md"),
    );
    expect(memoryPathspecs(MEMORY_FILES.status)).toEqual([".memory/status.md", ".hafiza/durum.md"]);
    expect(isMemoryPath(".hafiza/x.md")).toBe(true);
    expect(isMemoryPath(".memory\\x.md")).toBe(true);
    expect(isMemoryPath("src/.memory")).toBe(false);
  });
});

describe("veriYerCoz / anahtarliCoz / projeYerCoz", () => {
  it("veri klasörüne göre (DB_PATH klasörü)", () => {
    const old = root(["veri/ekip"]);
    expect(dataPlaceResolve(join(old, "veri"), "ekip")).toBe(join(old, "veri", "ekip"));
    expect(dataPlaceResolve(join(old, "veri"), "kurulum.json")).toBe(
      join(old, "veri", "kurulum.json"),
    );
    const newValue = root(["data/team", "data/setup.json"]);
    expect(dataPlaceResolve(join(newValue, "data"), "ekip")).toBe(join(newValue, "data", "team"));
    expect(dataPlaceResolve(join(newValue, "data"), "kurulum.json")).toBe(
      join(newValue, "data", "setup.json"),
    );
    // ikisi de yok: veri klasörünün adı data ise yeni
    expect(dataPlaceResolve(join(newValue, "data"), "ciktilar")).toBe(
      join(newValue, "data", "outputs"),
    );
    expect(dataPlaceResolve(join(old, "veri"), "ciktilar")).toBe(join(old, "veri", "ciktilar"));
  });

  it("anahtarlı taban (beyin, referanslar)", () => {
    const k = root(["data/knowledge/identity", "data/references/bars"]);
    expect(keyedResolve(join(k, "data", "knowledge"), "veri/beyin", "kimlik")).toBe(
      join(k, "data", "knowledge", "identity"),
    );
    expect(keyedResolve(join(k, "data", "references"), "veri/referanslar", "cita")).toBe(
      join(k, "data", "references", "bars"),
    );
    // depodaki tohum (packages/prompts/is-turleri) aynen
    const seed = root(["prompts/is-turleri"]);
    expect(keyedResolve(join(seed, "prompts"), "veri/beyin/kurallar", "is-turleri")).toBe(
      join(seed, "prompts", "is-turleri"),
    );
  });

  it("proje içi teslim → deliverables", () => {
    const k = root(["data", "projeler/a/deliverables", "projeler/b/teslim", "projeler/c"]);
    expect(projectPlaceResolve(join(k, "projeler", "a"), "teslim", { kok: k })).toBe(
      join(k, "projeler", "a", "deliverables"),
    );
    expect(projectPlaceResolve(join(k, "projeler", "b"), "teslim", { kok: k })).toBe(
      join(k, "projeler", "b", "teslim"),
    );
    expect(projectPlaceResolve(join(k, "projeler", "c"), "teslim", { kok: k })).toBe(
      join(k, "projeler", "c", "deliverables"),
    );
    const old = root(["veri", "projeler/c"]);
    expect(projectPlaceResolve(join(old, "projeler", "c"), "teslim", { kok: old })).toBe(
      join(old, "projeler", "c", "teslim"),
    );
  });

  it("kayıtlı eski mutlak yol yeni yerine yönlenir", () => {
    const k = root([
      "data/temp/onizleme.png",
      "projects/r/deliverables/rapor.json",
      "system/.memory/status.md",
    ]);
    expect(registeredPathResolve(join(k, "veri", "gecici", "onizleme.png"), k)).toBe(
      join(k, "data", "temp", "onizleme.png"),
    );
    expect(registeredPathResolve(join(k, "projeler", "r", "teslim", "rapor.json"), k)).toBe(
      join(k, "projects", "r", "deliverables", "rapor.json"),
    );
    expect(registeredPathResolve(join(k, "sistem", ".hafiza", "durum.md"), k)).toBe(
      join(k, "system", ".memory", "status.md"),
    );
    // bulunamazsa aynen
    expect(registeredPathResolve(join(k, "veri", "yok.png"), k)).toBe(join(k, "veri", "yok.png"));
  });
});

describe("teamPaths iki düzende", () => {
  it("eski ve yeni düzende doğru klasörler", () => {
    const old = root(["veri/gecici", "veri/referanslar", "veri/beyin"]);
    expect(teamPaths(old)).toMatchObject({
      scratch: join(old, "veri", "gecici"),
      references: join(old, "veri", "referanslar"),
      brain: join(old, "veri", "beyin"),
    });
    const newValue = root(["data/temp", "data/references", "data/knowledge"]);
    expect(teamPaths(newValue)).toMatchObject({
      scratch: join(newValue, "data", "temp"),
      references: join(newValue, "data", "references"),
      brain: join(newValue, "data", "knowledge"),
    });
  });
});

describe("eşleme tablosu", () => {
  it("onay #175 adları", () => {
    expect(FOLDERS["veri/beyin"]?.yeni).toBe("knowledge");
    expect(FOLDERS["proje:teslim"]?.yeni).toBe("deliverables");
    expect(FOLDERS.veri?.yeni).toBe("data");
  });

  it("taşıma sırası: iç klasör dış klasörden önce, ertelenenler yok", () => {
    const e = movingMappings();
    const order = (a: string) => e.findIndex((x) => x.anahtar === a);
    expect(order("veri/beyin/kurallar/is-turleri")).toBeLessThan(order("veri/beyin/kurallar"));
    expect(order("veri/beyin")).toBeLessThan(order("veri"));
    expect(e.some((x) => x.anahtar === "merkez")).toBe(false);
    expect(order("proje:.hafiza/durum.md")).toBeLessThan(order("proje:.hafiza"));
  });
});

/** Veri göçü bitti işaretli kök (scripts/data-migrate.mjs yazar). */
function migrated(paths: string[]): string {
  const k = root(paths);
  mkdirSync(join(k, "data", "migrations"), { recursive: true });
  writeFileSync(join(k, "data", "migrations", "data-migrate.done"), "x");
  return k;
}

describe("üçüncü dalga: dosya adları", () => {
  it("ekip dosyası: yeni varsa yeni, yalnız eski varsa eski, ikisi de yoksa klasör adına göre", () => {
    const a = root([
      "data/team/task-ledger.json",
      "data/team/task-owners.json",
      "data/team/is-sahipleri.json",
    ]);
    const team = join(a, "data", "team");
    expect(stateFile(team, "is-defteri.json")).toBe(join(team, "task-ledger.json"));
    expect(stateFile(team, "is-sahipleri.json")).toBe(join(team, "task-owners.json"));
    const b = root(["data/team/is-defteri.json"]);
    expect(stateFile(join(b, "data", "team"), "is-defteri.json")).toBe(
      join(b, "data", "team", "is-defteri.json"),
    );
    // ikisi de yok: veri göçü işareti yoksa eski ad (eski koordinatörle aynı dosya), varsa yeni ad
    const c0 = root(["data/team"]);
    expect(stateFile(join(c0, "data", "team"), "is-defteri.json")).toBe(
      join(c0, "data", "team", "is-defteri.json"),
    );
    const c = migrated(["data/team"]);
    expect(stateFile(join(c, "data", "team"), "is-defteri.json")).toBe(
      join(c, "data", "team", "task-ledger.json"),
    );
    const d = root(["veri/ekip"]);
    expect(stateFile(join(d, "veri", "ekip"), "is-defteri.json")).toBe(
      join(d, "veri", "ekip", "is-defteri.json"),
    );
  });

  it("dataPlaceResolve ile iç içe: ekip klasörü ve dosyası ayrı ayrı çözülür", () => {
    const k = root(["data/ekip/oturumlar.json"]);
    expect(dataPlaceResolve(join(k, "data"), "ekip", "oturumlar.json")).toBe(
      join(k, "data", "ekip", "oturumlar.json"),
    );
    const n = root(["data/team/sessions.json"]);
    expect(dataPlaceResolve(join(n, "data"), "ekip", "oturumlar.json")).toBe(
      join(n, "data", "team", "sessions.json"),
    );
  });

  it("ada göre kalıplar: rol ayarları, olaylar, kötü sürüm, site önizleme", () => {
    expect(patternMatch("veri/ekip", "yazilim.ayarlar.json")).toEqual({
      yeni: "yazilim.settings.json",
      wave: 3,
    });
    expect(patternMatch("veri/ekip", "calisan1.olaylar.ndjson")?.yeni).toBe(
      "calisan1.events.ndjson",
    );
    expect(patternMatch("veri/ekip", "ayarlar.json")).toBeNull();
    expect(patternMatch("veri/ekip", ".ayarlar.json")).toBeNull();
    expect(patternMatch("veri/claude-surumleri", "kotu-0.3.329.json")?.yeni).toBe(
      "bad-0.3.329.json",
    );
    expect(patternMatch("veri/logs", "site-onizleme-4401.log.err")?.yeni).toBe(
      "site-preview-4401.log.err",
    );
    expect(patternMatch("veri/logs", "web.log")).toBeNull();
    const n = root(["data/team/calisan1.settings.json"]);
    const team = join(n, "data", "team");
    expect(stateFile(team, "calisan1.ayarlar.json")).toBe(join(team, "calisan1.settings.json"));
    const o = root(["data/team/calisan1.ayarlar.json"]);
    expect(stateFile(join(o, "data", "team"), "calisan1.ayarlar.json")).toBe(
      join(o, "data", "team", "calisan1.ayarlar.json"),
    );
    const e = migrated(["data/team"]);
    expect(stateFile(join(e, "data", "team"), "calisan1.ayarlar.json")).toBe(
      join(e, "data", "team", "calisan1.settings.json"),
    );
    // düz ayarlar.json kalıba girmez ama kendi girdisi var
    expect(stateFile(join(e, "data", "team"), "ayarlar.json")).toBe(
      join(e, "data", "team", "settings.json"),
    );
  });

  it("günlükler: logs klasörü yeni düzen sayılır", () => {
    const k = migrated(["data/logs"]);
    const logs = join(k, "data", "logs");
    expect(logFile(logs, "guncelleme.log")).toBe(join(logs, "update.log"));
    expect(logFile(logs, "site-onizleme.log.err")).toBe(join(logs, "site-preview.log.err"));
    const o = root(["data/logs/guncelleme.log"]);
    expect(logFile(join(o, "data", "logs"), "guncelleme.log")).toBe(
      join(o, "data", "logs", "guncelleme.log"),
    );
  });

  it("bilgi deposu: eski ya da yeni kural adı", () => {
    const o = root(["data/knowledge/rules/ekip/ortak.md"]);
    const kb = join(o, "data", "knowledge");
    expect(keyedResolve(kb, "veri/beyin", "kurallar", "ekip", "ortak.md")).toBe(
      join(kb, "rules", "ekip", "ortak.md"),
    );
    const n = root(["data/knowledge/rules/team/common.md"]);
    const kn = join(n, "data", "knowledge");
    expect(keyedResolve(kn, "veri/beyin", "kurallar", "ekip", "ortak.md")).toBe(
      join(kn, "rules", "team", "common.md"),
    );
  });

  it("yeni adlar dalga 3 ve taşıma listesi 'logs → logs' girdisini içermez", () => {
    const e = movingMappings();
    expect(e.find((x) => x.anahtar === "veri/ekip/is-defteri.json")?.wave).toBe(3);
    expect(e.some((x) => x.anahtar === "veri/logs")).toBe(false);
    expect(e.find((x) => x.anahtar === "veri")?.wave).toBe(0);
  });
});

describe("katman sınırı: .env yeri", () => {
  it("yeni yer varsa onu okur", () => {
    const k = root(["data/config", "system"]);
    writeFileSync(join(k, "data", "config", ".env"), "A=1");
    writeFileSync(join(k, "system", ".env"), "A=2");
    expect(envFileFor(join(k, "system"))).toBe(join(k, "data", "config", ".env"));
  });

  it("yalnız eski yer varsa eski yeri okur (taşınmamış kurulum)", () => {
    const k = root(["data", "system"]);
    writeFileSync(join(k, "system", ".env"), "A=2");
    expect(envFileFor(join(k, "system"))).toBe(join(k, "system", ".env"));
  });

  it("ikisi de yoksa ve veri klasörü varsa yeni yer (yeni kurulum)", () => {
    const k = root(["data", "system"]);
    expect(envFileFor(join(k, "system"))).toBe(join(k, "data", "config", ".env"));
  });

  it("eski Türkçe düzende veri klasörü veri", () => {
    const k = root(["veri", "sistem"]);
    expect(envFileCandidates(join(k, "sistem")).yeni).toBe(join(k, "veri", "config", ".env"));
  });

  it("worktree: üstte veri klasörü yoksa canlı kurulumun .env'ine gitmez", () => {
    const k = root([".worktrees/calisan1/system"]);
    const wt = join(k, ".worktrees", "calisan1", "system");
    expect(envFileFor(wt)).toBe(join(wt, ".env"));
  });

  it("sürüm klasörü (core\\v0.5.0, Node'un çözdüğü gerçek yol) kökün .env'ini okur", () => {
    const k = root(["data/config", "core/v0.5.0", "system"]);
    writeFileSync(join(k, "data", "config", ".env"), "A=1");
    expect(logicalSystemDir(join(k, "core", "v0.5.0"))).toBe(join(k, "system"));
    expect(envFileFor(join(k, "core", "v0.5.0"))).toBe(join(k, "data", "config", ".env"));
  });

  it("core altında ama yanında system yoksa yol aynen kalır", () => {
    const k = root(["core/v1"]);
    expect(logicalSystemDir(join(k, "core", "v1"))).toBe(join(k, "core", "v1"));
    expect(logicalSystemDir(join(k, "system"))).toBe(join(k, "system"));
  });
});

describe("katman sınırı: kural katmanları", () => {
  it("sıra: çekirdek, açık eklentiler (kilit sırası), overrides, kullanıcı", () => {
    const k = root([
      "data",
      "system/packages/prompts",
      "extensions/plugins/b",
      "extensions/plugins/a",
    ]);
    writeFileSync(
      join(k, "extensions", LOCK_FILE),
      JSON.stringify({
        version: 1,
        plugins: [{ id: "b" }, { id: "kapali", enabled: false }, { id: "a" }, { id: "../kacis" }],
      }),
    );
    const l = ruleLayers(k);
    expect(l.map((x) => x.layer)).toEqual(["core", "plugin", "plugin", "overrides", "user"]);
    expect(l.filter((x) => x.layer === "plugin").map((x) => x.id)).toEqual(["b", "a"]);
    expect(l[0]!.dir).toBe(join(k, "system", "packages", "prompts"));
    expect(l.at(-1)!.dir).toBe(join(k, "data", "knowledge", "rules"));
  });

  it("bozuk ya da olmayan kilit dosyası: eklenti yok", () => {
    const k = root(["data", "extensions"]);
    expect(enabledPlugins(k)).toEqual([]);
    writeFileSync(join(k, "extensions", LOCK_FILE), "{bozuk");
    expect(enabledPlugins(k)).toEqual([]);
  });

  it("dosya başına en üst katman kazanır; kullanıcıda yoksa çekirdek varsayılanı", () => {
    const k = root([
      "data/knowledge/rules/team/common.md",
      "system/packages/prompts/team/common.md",
      "system/packages/prompts/team/worker.md",
      "system/packages/prompts/playbooks/code.md",
      "extensions/overrides/playbooks/code.md",
    ]);
    expect(layeredRuleFile(k, "ekip", "ortak.md")).toEqual({
      path: join(k, "data", "knowledge", "rules", "team", "common.md"),
      layer: "user",
    });
    expect(layeredRuleFile(k, "ekip", "calisan.md")?.layer).toBe("core");
    expect(layeredRuleFile(k, "is-turleri", "code.md")?.layer).toBe("overrides");
    expect(layeredRuleFile(k, "ekip", "yok.md")).toBeNull();
  });

  it("eski adlı kullanıcı klasörü (beyin/kurallar/ekip) de okunur", () => {
    const k = root(["veri/beyin/kurallar/ekip/ortak.md", "sistem/packages/prompts/team/common.md"]);
    expect(layeredRuleFile(k, "ekip", "ortak.md")?.path).toBe(
      join(k, "veri", "beyin", "kurallar", "ekip", "ortak.md"),
    );
  });
});
