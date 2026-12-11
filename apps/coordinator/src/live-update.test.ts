import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { openDatabase, settings } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { LIVE_UPDATE_REQUEST_KEY, VERSION_STATUS_KEY } from "@workspace/shared";
import {
  LiveUpdate,
  MANUAL_COORDINATOR_WAITING_MS,
  STABLE_MS,
  APP_TIMEOUT_MS,
  takeManualRequest,
  extractPlan,
  lastUpdateRecord,
  writeVersionStatus,
  isTerminalServerOld,
  type GitReader,
  type AppRequest,
} from "./live-update";
import type { Logger } from "./logger";

const log = { info() {}, warn() {}, error() {} } as unknown as Logger;

describe("planCikar", () => {
  it("koordinatör, web ve bağımlılık değişikliklerini ayırır", () => {
    expect(extractPlan(["apps/coordinator/src/index.ts"])).toMatchObject({
      koordinator: true,
      web: false,
      dependency: false,
    });
    expect(extractPlan(["apps/web/src/app/page.tsx"])).toMatchObject({
      koordinator: false,
      web: true,
    });
    expect(extractPlan(["packages/shared/src/team.ts"])).toMatchObject({
      koordinator: true,
      web: true,
      terminalSunucusu: true,
    });
    expect(extractPlan(["packages/prompts/team/common.md"])).toMatchObject({
      koordinator: true,
      web: false,
    });
    expect(extractPlan(["package-lock.json"])).toMatchObject({
      koordinator: true,
      web: true,
      dependency: true,
    });
  });

  it("belge, hafıza, test ve betik değişikliği yeniden başlatma istemez", () => {
    const p = extractPlan([
      "docs/kararlar.md",
      ".memory/technical.md",
      "apps/coordinator/src/team/terminals.test.ts",
      "scripts/start.ps1",
    ]);
    expect(p.koordinator || p.web || p.terminalSunucusu).toBe(false);
  });

  it("terminal sunucusunun yüklediği kodu tanır", () => {
    expect(extractPlan(["apps/coordinator/src/team/terminals.ts"]).terminalSunucusu).toBe(true);
    expect(extractPlan(["apps/coordinator/src/team/claude-version.ts"]).terminalSunucusu).toBe(
      true,
    );
    expect(extractPlan(["apps/coordinator/src/team/session-cleanup.ts"]).terminalSunucusu).toBe(
      true,
    );
    expect(extractPlan(["apps/coordinator/src/team/coordinator-session.ts"]).terminalSunucusu).toBe(
      false,
    );
    expect(extractPlan(["apps\\desktop\\main.cjs"]).masaustu).toBe(true);
  });

  it("terminal sunucusunun çalışırken okuduğu dosyaları tanır (2026-12-04: prompts/ekip → team)", () => {
    // --no-renames: yeniden adlandırmada eski ve yeni yol birlikte gelir.
    const p = extractPlan(["packages/prompts/ekip/ortak.md", "packages/prompts/team/common.md"]);
    expect(p.terminalSunucusu).toBe(true);
    expect(extractPlan(["packages/prompts/src/index.ts"]).terminalSunucusu).toBe(true);
    expect(extractPlan(["packages/nazik/bin/nazik.cmd"]).terminalSunucusu).toBe(true);
    expect(extractPlan(["apps/coordinator/bin/kuyruk.cmd"]).terminalSunucusu).toBe(true);
    expect(extractPlan(["packages/belge/src/render.ts"]).terminalSunucusu).toBe(false);
  });
});

function fakeGit(start: string) {
  const g = {
    headValue: start as string | null,
    branchValue: "main",
    isClean: true,
    dosyalar: ["apps/coordinator/src/index.ts"],
    bodies: ["Fix\n\nSurum-notu: Yüzler donmuyor", "Refactor"] as string[],
  };
  const reader: GitReader = {
    head: () => g.headValue,
    dal: () => g.branchValue,
    clean: () => g.isClean,
    changed: () => g.dosyalar,
    bodies: () => g.bodies,
  };
  return { g, okuyucu: reader };
}

function setup(busy: () => string | null = () => null) {
  let now = 1_000_000;
  const { g, okuyucu: reader } = fakeGit("a1");
  const applied: AppRequest[] = [];
  const c = new LiveUpdate({
    git: reader,
    log,
    busy: busy,
    apply: (i) => applied.push(i),
    now: () => now,
  });
  return { c, g, uygulanan: applied, advance: (ms: number) => (now += ms) };
}

describe("CanliGuncelleme", () => {
  it("main ilerleyince HEAD durulduktan sonra bir kez uygular", () => {
    const { c, g, uygulanan: applied, advance: ilerle } = setup();
    expect(c.tick()).toBe("yok");
    g.headValue = "b2";
    expect(c.tick()).toBe("bekliyor");
    ilerle(STABLE_MS / 2);
    expect(c.tick()).toBe("bekliyor");
    // Art arda ikinci teslim: süre yeniden başlar, ikisi birlikte uygulanır.
    g.headValue = "c3";
    expect(c.tick()).toBe("bekliyor");
    ilerle(STABLE_MS);
    expect(c.tick()).toBe("uygulandi");
    expect(applied).toEqual([
      { onceki: "a1", hedef: "c3", plan: expect.objectContaining({ koordinator: true }) },
    ]);
    ilerle(60_000);
    expect(c.tick()).toBe("bekliyor");
    expect(applied).toHaveLength(1);
  });

  it("sesli konuşma ya da süren iş varken erteler, boşalınca uygular", () => {
    let reason: string | null = "sesli konuşma açık";
    const { c, g, uygulanan: applied, advance: ilerle } = setup(() => reason);
    g.headValue = "b2";
    c.tick();
    ilerle(STABLE_MS);
    expect(c.tick()).toBe("ertelendi");
    ilerle(10 * 60_000);
    expect(c.tick()).toBe("ertelendi");
    expect(applied).toHaveLength(0);
    reason = null;
    expect(c.tick()).toBe("uygulandi");
  });

  it("yalnızca belge değiştiyse yeniden başlatmadan benimser", () => {
    const { c, g, uygulanan: applied, advance: ilerle } = setup();
    g.dosyalar = ["docs/kullanim.md"];
    g.headValue = "b2";
    c.tick();
    ilerle(STABLE_MS);
    expect(c.tick()).toBe("benimsendi");
    expect(c.calisan).toBe("b2");
    expect(applied).toHaveLength(0);
    expect(c.tick()).toBe("yok");
  });

  it("checkout kirli ya da main değilse beklemede kalır", () => {
    const { c, g, uygulanan: applied, advance: ilerle } = setup();
    g.headValue = "b2";
    g.isClean = false;
    c.tick();
    ilerle(STABLE_MS);
    expect(c.tick()).toBe("kirli");
    g.isClean = true;
    g.branchValue = "yazilim/x";
    expect(c.tick()).toBe("kirli");
    g.branchValue = "main";
    expect(c.tick()).toBe("uygulandi");
    expect(applied).toHaveLength(1);
  });

  it("betik koordinatörü değiştiremezse aynı hedefi tekrar denemez", () => {
    const { c, g, uygulanan: applied, advance: ilerle } = setup();
    g.headValue = "b2";
    c.tick();
    ilerle(STABLE_MS);
    expect(c.tick()).toBe("uygulandi");
    ilerle(APP_TIMEOUT_MS);
    expect(c.tick()).toBe("basarisiz");
    ilerle(STABLE_MS * 3);
    expect(c.tick()).toBe("yok");
    // Yeni bir teslim (düzeltme) gelince yeniden dener.
    g.headValue = "c3";
    c.tick();
    ilerle(STABLE_MS);
    expect(c.tick()).toBe("uygulandi");
    expect(applied.map((u) => u.hedef)).toEqual(["b2", "c3"]);
  });
});

describe("Güncelle düğmesi (elle istek)", () => {
  function setupManual(
    busy: () => string | null,
    busyManual?: () => string | null,
    coordinatorBusy?: () => string | null,
  ) {
    let now = 1_000_000;
    let record: { status: string; time: string } | null = null;
    const { g, okuyucu: reader } = fakeGit("a1");
    const applied: AppRequest[] = [];
    const c = new LiveUpdate({
      git: reader,
      log,
      busy: busy,
      ...(busyManual ? { busyManual: busyManual } : {}),
      ...(coordinatorBusy ? { coordinatorBusy: coordinatorBusy } : {}),
      lastRecord: () => record,
      apply: (i) => applied.push(i),
      now: () => now,
    });
    return {
      c,
      g,
      uygulanan: applied,
      advance: (ms: number) => (now += ms),
      zaman: () => now,
      kaydet: (k: typeof record) => (record = k),
    };
  }

  it("main yeniyse 'hazir'; basınca beklemeden ve ekip çalışırken de uygular", () => {
    const {
      c,
      g,
      uygulanan: applied,
    } = setupManual(
      () => "ekipte çalışan üye var",
      () => null,
    );
    expect(c.ozet().status).toBe("guncel");
    g.headValue = "b2";
    expect(c.tick()).toBe("bekliyor");
    expect(c.ozet()).toMatchObject({
      status: "hazir",
      running: "a1",
      target: "b2",
      notes: ["Yüzler donmuyor"],
      withoutNotes: 1,
    });
    c.request();
    expect(c.ozet().status).toBe("istendi");
    expect(c.tick()).toBe("uygulandi"); // STABIL_MS beklenmedi, ekip meşgulü sayılmadı
    expect(applied).toHaveLength(1);
    expect(c.ozet().status).toBe("uygulaniyor");
  });

  it("yalnız belge değiştiyse düğme görünmez", () => {
    const { c, g } = setupManual(
      () => null,
      () => null,
    );
    g.dosyalar = ["docs/kullanim.md"];
    g.headValue = "b2";
    expect(c.ozet().status).toBe("guncel");
  });

  it("koordinatör sürecinde süren iş varsa bekler, nedeni gösterir", () => {
    let reason: string | null = "süren görev var";
    const {
      c,
      g,
      uygulanan: applied,
    } = setupManual(
      () => "x",
      () => reason,
    );
    g.headValue = "b2";
    c.request();
    expect(c.tick()).toBe("ertelendi");
    expect(c.ozet()).toMatchObject({ status: "istendi", waiting: "süren görev var" });
    reason = null;
    expect(c.tick()).toBe("uygulandi");
    expect(applied).toHaveLength(1);
  });

  it("koordinatör turu sürüyorsa en fazla 2 dk bekler, sonra tur kesilerek uygular", () => {
    let coordinator: string | null = "koordinatör çalışıyor";
    const {
      c,
      g,
      uygulanan: applied,
      advance: ilerle,
    } = setupManual(
      () => "x",
      () => null,
      () => coordinator,
    );
    g.headValue = "b2";
    c.request();
    expect(c.tick()).toBe("ertelendi");
    expect(c.ozet().waiting).toBe(
      "koordinatör çalışıyor; the turn will be cut and the update applied in at most 120 s",
    );
    ilerle(60_000);
    c.request(); // tekrar basmak süreyi uzatmaz
    expect(c.tick()).toBe("ertelendi");
    expect(c.ozet().waiting).toContain("at most 60 s");
    ilerle(MANUAL_COORDINATOR_WAITING_MS - 60_000);
    expect(c.tick()).toBe("uygulandi");
    expect(applied).toHaveLength(1);

    // tur süre dolmadan biterse hemen uygulanır
    const k2 = setupManual(
      () => "x",
      () => null,
      () => coordinator,
    );
    const c2 = k2.c;
    coordinator = "koordinatör çalışıyor";
    k2.g.headValue = "b2";
    c2.request();
    expect(c2.tick()).toBe("ertelendi");
    k2.advance(10_000);
    coordinator = null;
    expect(c2.tick()).toBe("uygulandi");
  });

  it("otomatik güncelleme koordinatör turunu kesmez (süre sınırı yalnız elle istekte)", () => {
    const {
      c,
      g,
      uygulanan: applied,
      advance: ilerle,
    } = setupManual(
      () => "koordinatör çalışıyor",
      undefined,
      () => "koordinatör çalışıyor",
    );
    g.headValue = "b2";
    c.tick();
    ilerle(STABLE_MS + MANUAL_COORDINATOR_WAITING_MS * 5);
    expect(c.tick()).toBe("ertelendi");
    expect(applied).toHaveLength(0);
  });

  it("derleme hata verirse zaman aşımı beklenmeden 'basarisiz'; Tekrar dene yeniden uygular", () => {
    const {
      c,
      g,
      uygulanan: applied,
      advance: ilerle,
      zaman: time,
      kaydet: save,
    } = setupManual(
      () => null,
      () => null,
    );
    g.headValue = "b2";
    c.request();
    expect(c.tick()).toBe("uygulandi");
    ilerle(30_000);
    expect(c.tick()).toBe("bekliyor");
    save({ status: "basarisiz", time: new Date(time()).toISOString() });
    expect(c.tick()).toBe("basarisiz");
    expect(c.ozet().status).toBe("basarisiz");
    expect(c.tick()).toBe("yok"); // kendiliğinden tekrar denemez
    c.request();
    expect(c.tick()).toBe("uygulandi");
    expect(applied.map((u) => u.hedef)).toEqual(["b2", "b2"]);
  });

  it("web isteği → koordinatör alır → durum web'in okuduğu ayara yazılır (gerçek DB)", () => {
    const dir = mkdtempSync(join(tmpdir(), "canli-db-"));
    const o = openDatabase({
      path: join(dir, "w.db"),
      migrationsFolder: defaultMigrationsFolder(),
    });
    try {
      const {
        c,
        g,
        uygulanan: applied,
      } = setupManual(
        () => "ekipte çalışan üye var",
        () => null,
      );
      g.headValue = "b2";
      expect(takeManualRequest(o.db)).toBe(false);
      // apps/web/src/app/api/update/route.ts POST ile aynı yazım
      o.db
        .insert(settings)
        .values({ key: LIVE_UPDATE_REQUEST_KEY, value: new Date().toISOString() })
        .run();
      if (takeManualRequest(o.db)) c.request();
      expect(takeManualRequest(o.db)).toBe(false); // istek bir kez alınır
      c.tick();
      writeVersionStatus(o.db, c.ozet());
      const raw = o.db.select().from(settings).where(eq(settings.key, VERSION_STATUS_KEY)).get();
      expect(JSON.parse(raw!.value)).toMatchObject({ status: "uygulaniyor", target: "b2" });
      expect(applied).toHaveLength(1);
      o.db
        .insert(settings)
        .values({
          key: "guncelleme",
          value: JSON.stringify({ durum: "basarisiz", zaman: "2026-10-10T10:00:00Z" }),
        })
        .run();
      expect(lastUpdateRecord(o.db)).toMatchObject({
        status: "basarisiz",
        time: "2026-10-10T10:00:00Z",
      });
    } finally {
      o.sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("terminalSunucusuEskiMi", () => {
  it("sunucunun commit'inden bu yana yüklediği kod değiştiyse eski", () => {
    const { g, okuyucu: reader } = fakeGit("b2");
    g.dosyalar = ["apps/coordinator/src/team/terminals.ts"];
    expect(isTerminalServerOld("a1", reader)).toBe(true);
    expect(isTerminalServerOld("b2", reader)).toBe(false);
    expect(isTerminalServerOld(null, reader)).toBe(false);
    g.dosyalar = ["apps/coordinator/src/team/coordinator-session.ts"];
    expect(isTerminalServerOld("a1", reader)).toBe(false);
  });

  it("taşınmadan önceki depo klasöründen çalışan sunucu, commit aynı olsa da eski", () => {
    const { okuyucu: reader } = fakeGit("b2");
    const root = join(tmpdir(), "Workspace", "system");
    expect(isTerminalServerOld("b2", reader, join(tmpdir(), "Workspace", "sistem"), root)).toBe(
      true,
    );
    expect(isTerminalServerOld("b2", reader, `${root}/`, root)).toBe(false);
    if (process.platform === "win32")
      expect(isTerminalServerOld("b2", reader, root.toUpperCase(), root)).toBe(false);
    // Eski sunucuların bilgi dosyasında depo yok: yalnız commit'e bakılır.
    expect(isTerminalServerOld("b2", reader, undefined, root)).toBe(false);
  });
});

// 2026-12-09: başarısız güncelleme artık ana checkout'ta revert yapmaz; önceki sürüm ayrı klasörden
// çalışır, main hedefte kalır. Geri dönen koordinatör ana checkout'u izler (rollback-state.ts).
describe("geri alma klasöründen çalışan koordinatör", () => {
  function setupRollback() {
    let now = 1_000_000;
    // Ana checkout başarısız hedefte (b2); çalışan kod önceki commit (a1).
    const { g, okuyucu: reader } = fakeGit("b2");
    const applied: AppRequest[] = [];
    const c = new LiveUpdate({
      git: reader,
      running: "a1",
      failedTarget: "b2",
      log,
      busy: () => null,
      apply: (i) => applied.push(i),
      now: () => now,
    });
    return { c, g, applied, advance: (ms: number) => (now += ms) };
  }

  it("başarısız hedefi kendiliğinden yeniden denemez, düğme 'basarisiz' gösterir", () => {
    const { c, applied, advance } = setupRollback();
    expect(c.calisan).toBe("a1");
    expect(c.tick()).toBe("yok");
    advance(STABLE_MS * 10);
    expect(c.tick()).toBe("yok");
    expect(applied).toHaveLength(0);
    expect(c.ozet()).toMatchObject({ status: "basarisiz", running: "a1", target: "b2" });
  });

  it("main ilerleyince (düzeltme girdi) çalışan commit'ten yeni hedefe uygular", () => {
    const { c, g, applied, advance } = setupRollback();
    g.headValue = "c3";
    expect(c.tick()).toBe("bekliyor");
    advance(STABLE_MS);
    expect(c.tick()).toBe("uygulandi");
    expect(applied).toEqual([{ onceki: "a1", hedef: "c3", plan: expect.anything() }]);
  });

  it("Güncelle'ye basılınca aynı hedef yeniden denenir", () => {
    const { c, applied } = setupRollback();
    c.request();
    expect(c.tick()).toBe("uygulandi");
    expect(applied).toEqual([{ onceki: "a1", hedef: "b2", plan: expect.anything() }]);
  });
});
