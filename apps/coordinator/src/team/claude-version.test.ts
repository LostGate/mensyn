import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  ClaudeUpdater,
  ERROR_INTERVAL_MS,
  CHECK_INTERVAL_MS,
  PAKET,
  cliEstimated,
  readStatus,
  activeVersion,
  exePath,
  markBad,
  badVersions,
  extractVersionError,
  versionCompare,
  pickVersion,
  writeTrigger,
  ENV_WARNING_THRESHOLD,
  type FileOperations,
  type NpmClient,
  type VersionRecord,
} from "./claude-version";

const T0 = Date.parse("2026-11-14T10:00:00Z");

/** Sahte npm: `enYeniSurum` kayıt defterindeki en yeni; kur() klasöre sahte exe yazar (içerik = sürüm). */
function fakeNpm(o: { enYeni?: string; networkNone?: boolean; bozuk?: Set<string> } = {}) {
  const built: string[] = [];
  const npm: NpmClient & { built: string[]; newestVersion: string | undefined } = {
    built: built,
    newestVersion: o.enYeni,
    async enYeni() {
      if (o.networkNone) throw new Error("getaddrinfo ENOTFOUND registry.npmjs.org");
      return npm.newestVersion!;
    },
    async kur(paket, version, target) {
      expect(paket).toBe(PAKET);
      built.push(version);
      const exe = join(target, "node_modules", ...PAKET.split("/"), "claude.exe");
      mkdirSync(dirname(exe), { recursive: true });
      writeFileSync(exe, o.bozuk?.has(version) ? "BOZUK" : version);
    },
  };
  return npm;
}

/** Sahte `--version`: exe içeriği "0.3.N" ise 2.1.N, "BOZUK" ise hata. */
async function tryFake(exe: string): Promise<string> {
  const { readFileSync } = await import("node:fs");
  const content = readFileSync(exe, "utf8");
  if (content === "BOZUK") throw new Error("Command failed: claude.exe --version (kod 3221225781)");
  return cliEstimated(content);
}

function setup(
  o: {
    enYeni?: string;
    networkNone?: boolean;
    bozuk?: Set<string>;
    bosta?: boolean;
    gorev?: () => Promise<unknown>;
    dosya?: FileOperations;
    attempt?: (exe: string) => Promise<string>;
  } = {},
) {
  const root = mkdtempSync(join(tmpdir(), "claude-surum-"));
  const packagePath = join(root, "lock", "claude.exe");
  mkdirSync(dirname(packagePath), { recursive: true });
  writeFileSync(packagePath, "0.3.325");
  const npm = fakeNpm(o);
  const notifications: { metin: string; acil: boolean }[] = [];
  let now = T0;
  const idle = { deger: o.bosta ?? true };
  const g = new ClaudeUpdater({
    kok: root,
    npm,
    attempt: o.attempt ?? tryFake,
    paket: () => ({ sdk: "0.3.325", yol: packagePath }),
    teamIdle: () => idle.deger,
    notify: (text, urgent) => notifications.push({ metin: text, acil: urgent }),
    log: { info: vi.fn(), warn: vi.fn() },
    now: () => now,
    ...(o.gorev ? { logTask: o.gorev } : {}),
    ...(o.dosya ? { dosya: o.dosya } : {}),
    bekle: async () => {},
  });
  const paket: VersionRecord = { sdk: "0.3.325", cli: "2.1.325", yol: packagePath };
  const pick = () => {
    const d = readStatus(root);
    return pickVersion(d, badVersions(root, now), paket);
  };
  return {
    kok: root,
    g,
    npm,
    bildirimler: notifications,
    bosta: idle,
    sec: pick,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe("sürüm karşılaştırma ve seçim", () => {
  it("sayısal karşılaştırır", () => {
    expect(versionCompare("0.3.330", "0.3.325")).toBe(1);
    expect(versionCompare("0.3.99", "0.3.100")).toBe(-1);
    expect(versionCompare("2.1.290", "2.1.290")).toBe(0);
  });

  it("çöken etkin sürümü atlar, yedeğe; o da yoksa package-lock exe'sine döner", () => {
    const k = mkdtempSync(join(tmpdir(), "claude-sec-"));
    const path = (v: string) => join(k, v);
    for (const v of ["a", "b", "p"]) writeFileSync(path(v), "");
    const paket = { sdk: "0.3.325", cli: "2.1.325", yol: path("p") };
    const d = {
      aktif: { sdk: "0.3.340", cli: "2.1.340", yol: path("a") },
      yedek: { sdk: "0.3.330", cli: "2.1.330", yol: path("b") },
      kotu: [],
      silinecek: [],
    };
    expect(pickVersion(d, new Set(), paket).sdk).toBe("0.3.340");
    expect(pickVersion(d, new Set(["0.3.340"]), paket).sdk).toBe("0.3.330");
    expect(pickVersion(d, new Set(["0.3.340", "0.3.330"]), paket).sdk).toBe("0.3.325");
    // dosyası silinmiş sürüm seçilmez
    expect(pickVersion(d, new Set(), paket, { isExists: (p) => p !== path("a") }).sdk).toBe(
      "0.3.330",
    );
    // package-lock elle daha yeniye çekildiyse o kazanır
    expect(pickVersion(d, new Set(), { ...paket, sdk: "0.3.400" }).sdk).toBe("0.3.400");
  });

  it("JS API için yalnız aynı ana.küçük SDK sürümü (0.4 atlamasında package-lock exe'si)", () => {
    const k = mkdtempSync(join(tmpdir(), "claude-sec-"));
    writeFileSync(join(k, "a"), "");
    const paket = { sdk: "0.3.325", cli: "2.1.325", yol: join(k, "p") };
    const d = { aktif: { sdk: "0.4.1", cli: "2.2.1", yol: join(k, "a") }, kotu: [], silinecek: [] };
    expect(pickVersion(d, new Set(), paket).sdk).toBe("0.4.1");
    expect(pickVersion(d, new Set(), paket, { compatible: "0.3.325" }).sdk).toBe("0.3.325");
  });

  it("klasör ayarlı değilse ya da boşsa package-lock exe'si", () => {
    const e = activeVersion({
      env: { WORKSPACE_CLAUDE_VERSIONS: mkdtempSync(join(tmpdir(), "bos-")) },
    });
    expect(e.yol).toMatch(/claude-agent-sdk-win32-x64[\\/]claude(\.exe)?$/);
    expect(activeVersion({ env: {} }).yol).toBe(e.yol);
  });
});

describe("erken uyarı: sürüm hatası", () => {
  const REAL =
    "API Error: 400 Claude Code 2.1.283 does not support this model; version 2.1.290 or newer is required. Run 'claude update', or update the Claude desktop app, then try again.";

  it("gerçek hata metnini yakalar (renk kodları ve satır kırılmasıyla da)", () => {
    expect(extractVersionError(REAL, "2.1.283")).toEqual({ mevcut: "2.1.283", gereken: "2.1.290" });
    const colored =
      "\x1b[31m⎿ API Error: 400 Claude Code 2.1.283 does not support\r\n  this model; version 2.1.290 or\x1b[0m newer is required.";
    expect(extractVersionError(colored, "2.1.283")).toEqual({
      mevcut: "2.1.283",
      gereken: "2.1.290",
    });
  });

  it("başka sürüm numaralı metin (dosya/test çıktısı) yanlış alarm vermez", () => {
    expect(extractVersionError(REAL, "2.1.325")).toBeNull();
    expect(extractVersionError("does not support this model", "2.1.283")).toBeNull();
  });
});

describe("ClaudeGuncelleyici", () => {
  it("yeni sürüm: ayrı klasöre kurar, dener, ekip boşken etkinleştirir", async () => {
    const t = setup({ enYeni: "0.3.330", bosta: false });
    await t.g.tick();
    let d = readStatus(t.kok);
    expect(t.npm.built).toEqual(["0.3.330"]);
    expect(d.bekleyen).toMatchObject({ sdk: "0.3.330", cli: "2.1.330" });
    expect(existsSync(exePath(t.kok, "0.3.330"))).toBe(true);
    expect(d.aktif).toBeUndefined(); // ekip meşgul: geçiş yok
    expect(t.sec().sdk).toBe("0.3.325");
    expect(d.paket?.cli).toBe("2.1.325");

    t.bosta.deger = true;
    t.advance(60_000);
    await t.g.tick();
    d = readStatus(t.kok);
    expect(d.aktif?.sdk).toBe("0.3.330");
    expect(d.bekleyen).toBeUndefined();
    expect(d.yedek).toBeUndefined(); // önceki package-lock'tu; o zaten son çare
    expect(t.sec().sdk).toBe("0.3.330");
    expect(t.npm.built).toEqual(["0.3.330"]); // 24 saat dolmadan yeniden sorulmaz
    expect(t.bildirimler.at(-1)?.metin).toContain("2.1.330 is now active");
    expect(t.bildirimler.at(-1)?.acil).toBe(false);
  });

  it("günlük görev (Anthropic güncellemeleri) aynı turda çağrılır; hatası turu bozmaz", async () => {
    const task = vi.fn(() => Promise.reject(new Error("ağ yok")));
    const t = setup({ enYeni: "0.3.325", gorev: task });
    await t.g.tick();
    await t.g.tick();
    expect(task).toHaveBeenCalledTimes(2);
    expect(readStatus(t.kok).sonSonuc).toContain("up to date");
  });

  it("güncelse kurmaz; günde bir kez kontrol eder", async () => {
    const t = setup({ enYeni: "0.3.325" });
    const count = vi.spyOn(t.npm, "enYeni");
    await t.g.tick();
    t.advance(CHECK_INTERVAL_MS - 1000);
    await t.g.tick();
    expect(count).toHaveBeenCalledTimes(1);
    t.advance(2000);
    await t.g.tick();
    expect(count).toHaveBeenCalledTimes(2);
    expect(t.npm.built).toEqual([]);
    expect(readStatus(t.kok).sonSonuc).toContain("up to date");
  });

  it("denemesi başarısız sürüm: geçilmez, işaretlenir, bir daha kurulmaz", async () => {
    const t = setup({ enYeni: "0.3.330", bozuk: new Set(["0.3.330"]) });
    await t.g.tick();
    let d = readStatus(t.kok);
    expect(d.bekleyen).toBeUndefined();
    expect(d.aktif).toBeUndefined();
    expect(d.kotu).toContain("0.3.330");
    expect(d.uyari).toContain("0.3.330");
    expect(existsSync(join(t.kok, "0.3.330"))).toBe(false);
    expect(existsSync(join(t.kok, "0.3.330.kur"))).toBe(false);
    expect(t.bildirimler.at(-1)).toMatchObject({ acil: true });
    expect(t.sec().sdk).toBe("0.3.325");
    t.advance(CHECK_INTERVAL_MS);
    await t.g.tick();
    expect(t.npm.built).toEqual(["0.3.330"]);
    d = readStatus(t.kok);
    expect(d.sonSonuc).toContain("failed before");
  });

  it("açılışta çöken etkin sürüm: seçim hemen yedeğe döner, tur durumu düzeltir", async () => {
    const t = setup({ enYeni: "0.3.330" });
    await t.g.tick(); // 330 kuruldu + etkin
    t.npm.newestVersion = "0.3.335";
    t.advance(CHECK_INTERVAL_MS);
    await t.g.tick(); // 335 etkin, 330 yedek
    expect(readStatus(t.kok)).toMatchObject({
      aktif: { sdk: "0.3.335" },
      yedek: { sdk: "0.3.330" },
    });

    // terminal sunucusu işaretler; koordinatör turu beklenmeden seçim yedeğe döner
    markBad(t.kok, "0.3.335", "calisan1 açılışında çıkış kodu 1");
    expect(t.sec().sdk).toBe("0.3.330");

    t.advance(60_000);
    await t.g.tick();
    const d = readStatus(t.kok);
    expect(d.aktif?.sdk).toBe("0.3.330");
    expect(d.yedek).toBeUndefined();
    expect(d.kotu).toContain("0.3.335");
    expect(d.uyari).toContain("2.1.335 failed on startup");
    expect(existsSync(join(t.kok, "0.3.335"))).toBe(false);
    expect(t.bildirimler.at(-1)).toMatchObject({ acil: true });
  });

  it("eski sürümlerin yalnız sonuncusu yedek kalır", async () => {
    const t = setup({ enYeni: "0.3.330" });
    await t.g.tick();
    for (const v of ["0.3.335", "0.3.340"]) {
      t.npm.newestVersion = v;
      t.advance(CHECK_INTERVAL_MS);
      await t.g.tick();
    }
    const d = readStatus(t.kok);
    expect(d).toMatchObject({ aktif: { sdk: "0.3.340" }, yedek: { sdk: "0.3.335" } });
    expect(existsSync(join(t.kok, "0.3.330"))).toBe(false);
    expect(existsSync(join(t.kok, "0.3.335"))).toBe(true);
    expect(existsSync(join(t.kok, "0.3.340"))).toBe(true);
  });

  it("ağ yok: hiçbir şey değişmez, bir saat sonra yeniden dener", async () => {
    const t = setup({ networkNone: true });
    const count = vi.spyOn(t.npm, "enYeni");
    await t.g.tick();
    const d = readStatus(t.kok);
    expect(d.sonSonuc).toContain("npm unreachable");
    expect(d.aktif).toBeUndefined();
    expect(t.bildirimler).toEqual([]); // sıradan kontrolde sessiz
    t.advance(ERROR_INTERVAL_MS - 1000);
    await t.g.tick();
    expect(count).toHaveBeenCalledTimes(1);
    t.advance(2000);
    await t.g.tick();
    expect(count).toHaveBeenCalledTimes(2);
    expect(t.sec().sdk).toBe("0.3.325");
  });

  it("sürüm hatası tetiği: 24 saat beklemeden kurar ve ekip meşgulken bile hemen geçer", async () => {
    const t = setup({ enYeni: "0.3.325", bosta: false });
    await t.g.tick(); // güncel
    t.npm.newestVersion = "0.3.330";
    t.advance(60_000);
    writeTrigger(t.kok, {
      zaman: new Date(T0 + 60_000).toISOString(),
      rol: "calisan6",
      mevcut: "2.1.325",
      gereken: "2.1.330",
    });
    await t.g.tick();
    const d = readStatus(t.kok);
    expect(d.aktif?.sdk).toBe("0.3.330");
    expect(t.sec().sdk).toBe("0.3.330");
    expect(t.bildirimler.at(-1)).toMatchObject({ acil: true });
    expect(t.bildirimler.at(-1)?.metin).toContain("reopens on the new version");
    // aynı tetik ikinci kez işlenmez
    t.advance(60_000);
    await t.g.tick();
    expect(t.npm.built).toEqual(["0.3.330"]);
  });

  it("sürüm hatası ama npm'de daha yenisi yok: acil uyarı ve ekip durum uyarısı", async () => {
    const t = setup({ enYeni: "0.3.325" });
    writeTrigger(t.kok, {
      zaman: new Date(T0).toISOString(),
      rol: "calisan6",
      mevcut: "2.1.325",
      gereken: "2.1.330",
    });
    await t.g.tick();
    expect(readStatus(t.kok).uyari).toContain("no newer version on npm");
    expect(t.bildirimler.at(-1)).toMatchObject({ acil: true });
  });

  it("sürüm hatası ve ağ yok: acil bildirim", async () => {
    const t = setup({ networkNone: true });
    writeTrigger(t.kok, {
      zaman: new Date(T0).toISOString(),
      rol: "calisan6",
      mevcut: "2.1.325",
      gereken: "2.1.330",
    });
    await t.g.tick();
    expect(t.bildirimler.at(-1)?.metin).toContain("npm was unreachable");
    expect(readStatus(t.kok).uyari).toContain("npm unreachable");
  });
});

// 2026-12-01: 0.3.333 kurulumunda `--version` denemesinden hemen sonra `.kur` klasörü yeniden
// adlandırılamadı (EPERM) ve sürüm 7 gün kötü sayıldı. Windows'ta çalışmış bir exe'yi içeren klasör,
// süreç kapandıktan sonra da Defender taraması bitene dek taşınamaz; aşağıdaki sahte dosya sistemi
// bu kilidi benzetir.
describe("dosya kilidi (EPERM)", () => {
  const eperm = (path: string) =>
    Object.assign(
      new Error(`EPERM: operation not permitted, rename '${path}' -> '${path.slice(0, -4)}'`),
      {
        code: "EPERM",
      },
    );

  /** Bir exe çalıştırılınca klasörü `sure` taşıma girişimi boyunca kilitli kalır (tarama). */
  function lockedFile(duration: number) {
    const lock = new Map<string, number>();
    const moves: string[] = [];
    const file: FileOperations = {
      tasi(a, b) {
        moves.push(a);
        const remaining = lock.get(a) ?? 0;
        if (remaining > 0) {
          lock.set(a, remaining - 1);
          throw eperm(a);
        }
        renameSync(a, b);
      },
      sil: (path) => rmSync(path, { recursive: true, force: true }),
    };
    const attempt = async (exe: string) => {
      const folder = exe.split(/[\\/]node_modules[\\/]/)[0]!;
      lock.set(folder, duration);
      return tryFake(exe);
    };
    return { dosya: file, dene: attempt, tasimalar: moves, kilit: lock };
  }

  it("denenen exe'nin klasörü kilitli kalsa da sürüm kurulur (taşıma denemeden önce)", async () => {
    // Uzun kilit: eski sıra (dene → taşı) bütün yinelemeleri tüketip EPERM verirdi.
    const k = lockedFile(1000);
    const t = setup({ enYeni: "0.3.333", dosya: k.dosya, attempt: k.dene });
    await t.g.tick();
    const d = readStatus(t.kok);
    expect(d.kotu).toEqual([]);
    expect(d.aktif).toMatchObject({ sdk: "0.3.333", cli: "2.1.333" });
    expect(d.uyari).toBeUndefined();
    expect(existsSync(exePath(t.kok, "0.3.333"))).toBe(true);
    expect(existsSync(join(t.kok, "0.3.333.kur"))).toBe(false);
    expect(k.tasimalar).toEqual([join(t.kok, "0.3.333.kur")]);
  });

  it("kurulumdan hemen sonraki kısa kilitte bekleyip yineler", async () => {
    const k = lockedFile(0);
    const t = setup({ enYeni: "0.3.333", dosya: k.dosya, attempt: k.dene });
    const setupNpm = t.npm.kur.bind(t.npm);
    t.npm.kur = async (p, v, h) => {
      await setupNpm(p, v, h);
      k.kilit.set(h, 3); // tarayıcı yeni exe'yi tutuyor
    };
    await t.g.tick();
    expect(readStatus(t.kok).aktif?.sdk).toBe("0.3.333");
    expect(k.tasimalar).toHaveLength(4);
  });

  it("kalıcı kilit: sürüm kötü sayılmaz, saatte bir yeniden denenir, tek kez uyarılır", async () => {
    const k = lockedFile(0);
    const t = setup({ enYeni: "0.3.333", dosya: k.dosya, attempt: k.dene });
    const setupNpm = t.npm.kur.bind(t.npm);
    t.npm.kur = async (p, v, h) => {
      await setupNpm(p, v, h);
      k.kilit.set(h, Number.POSITIVE_INFINITY);
    };
    await t.g.tick();
    let d = readStatus(t.kok);
    expect(d.kotu).toEqual([]);
    expect(badVersions(t.kok, T0).size).toBe(0);
    expect(d.ortamHatasi).toMatchObject({ sdk: "0.3.333", sayi: 1 });
    expect(d.sonSonuc).toContain("EPERM");
    expect(d.uyari).toBeUndefined(); // tek seferlik kilit sessiz
    expect(t.bildirimler).toEqual([]);
    expect(existsSync(join(t.kok, "0.3.333.kur"))).toBe(false);

    t.advance(ERROR_INTERVAL_MS - 60_000);
    await t.g.tick();
    expect(t.npm.built).toEqual(["0.3.333"]); // bir saat dolmadan denenmez

    for (let i = 2; i <= ENV_WARNING_THRESHOLD + 2; i++) {
      t.advance(ERROR_INTERVAL_MS);
      await t.g.tick();
      expect(readStatus(t.kok).ortamHatasi?.sayi).toBe(i);
    }
    d = readStatus(t.kok);
    expect(t.npm.built).toHaveLength(ENV_WARNING_THRESHOLD + 2);
    expect(d.uyari).toContain("0.3.333");
    const warnings = t.bildirimler.filter((b) => b.metin.includes("failed to install"));
    expect(warnings).toHaveLength(1); // her denemede yeniden bildirilmez
    // sonraki denemelerde metin değişmez (sayı yok): farkındalıkta kalkıp yeniden açılmaz
    t.advance(ERROR_INTERVAL_MS);
    await t.g.tick();
    expect(readStatus(t.kok).uyari).toBe(d.uyari);

    // kilit kalkınca kurulur, uyarı ve sayaç silinir
    t.npm.kur = setupNpm;
    k.kilit.clear();
    t.advance(ERROR_INTERVAL_MS);
    await t.g.tick();
    d = readStatus(t.kok);
    expect(d.aktif?.sdk).toBe("0.3.333");
    expect(d.ortamHatasi).toBeUndefined();
    expect(d.uyari).toBeUndefined();
  });

  it("eski koddan kalan EPERM işareti geçersiz: 0.3.333 günü beklemeden yeniden denenir", async () => {
    const t = setup({ enYeni: "0.3.333" });
    // laptoptaki kayıtların aynısı (veri\claude-surumleri, 2026-12-01)
    writeFileSync(
      join(t.kok, "kotu-0.3.333.json"),
      JSON.stringify({
        zaman: new Date(T0 - 2 * 3_600_000).toISOString(),
        neden:
          "--version denemesi: EPERM: operation not permitted, rename 'C:\\Workspace\\veri\\claude-surumleri\\0.3.333.kur' -> 'C:\\Workspace\\veri\\claude-surumleri\\0.3.333'",
        bitis: new Date(T0 + 5 * 24 * 3_600_000).toISOString(),
        tur: "deneme",
        sayi: 1,
      }),
    );
    const time = new Date(T0 - 2 * 3_600_000).toISOString();
    writeFileSync(
      join(t.kok, "durum.json"),
      JSON.stringify({
        kotu: ["0.3.333"],
        silinecek: [],
        sonKontrol: time,
        sonBasarili: time,
        enYeni: "0.3.333",
        uyari: "Claude Code otomatik güncelleme: 0.3.333 denemesi başarısız (EPERM: …)",
      }),
    );
    expect(badVersions(t.kok, T0).size).toBe(0);
    await t.g.tick();
    const d = readStatus(t.kok);
    expect(t.npm.built).toEqual(["0.3.333"]);
    expect(d.aktif?.sdk).toBe("0.3.333");
    expect(d.kotu).toEqual([]);
    expect(d.uyari).toBeUndefined();
  });

  it("gerçek `--version` hatası hâlâ kötü işaretidir", () => {
    const k = mkdtempSync(join(tmpdir(), "claude-kotu-"));
    markBad(
      k,
      "0.3.340",
      "--version denemesi: Command failed: claude.exe --version (kod 3221225781)",
      {
        tur: "deneme",
        now: T0,
      },
    );
    expect(badVersions(k, T0).has("0.3.340")).toBe(true);
  });
});
