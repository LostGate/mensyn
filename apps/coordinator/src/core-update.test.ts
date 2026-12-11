import { describe, expect, it, vi } from "vitest";
import type { Integrity } from "@workspace/shared/core-version";
import {
  CoreUpdate,
  CORE_APP_TIMEOUT_MS,
  INTEGRITY_INTERVAL_MS,
  MANUAL_COORDINATOR_WAITING_MS,
  type CoreView,
} from "./core-update";

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never;

function setup(view: Partial<CoreView> = {}, integrity?: () => Integrity) {
  let now = Date.parse("2026-12-06T10:00:00Z");
  const v: CoreView = {
    current: "v0.4.0",
    previous: "v0.3.0",
    newest: "v0.5.0",
    journal: null,
    ...view,
  };
  const applied: [string, string][] = [];
  const state = {
    busy: null as string | null,
    coordinatorBusy: null as string | null,
    abandoned: false,
    recovered: 0,
    fetched: 0,
  };
  const u = new CoreUpdate({
    log,
    view: () => v,
    fetch: async () => {
      state.fetched++;
    },
    bodies: () => ["Surum-notu: Yeni kart", "Fix a thing"],
    busyManual: () => state.busy,
    coordinatorBusy: () => state.coordinatorBusy,
    apply: (kind, target) => applied.push([kind, target]),
    recover: () => state.recovered++,
    isAbandoned: () => state.abandoned,
    ...(integrity ? { integrity } : {}),
    now: () => now,
  });
  return { u, v, applied, state, advance: (ms: number) => (now += ms), now: () => now };
}

describe("CoreUpdate", () => {
  it("yeni sürüm varsa 'hazır' ve notlar; kendiliğinden kurmaz", () => {
    const { u, applied, state } = setup();
    expect(u.tick()).toBe("yok");
    expect(applied).toEqual([]);
    expect(state.fetched).toBe(1);
    const s = u.ozet();
    expect(s).toMatchObject({
      status: "hazir",
      release: { running: "v0.4.0", target: "v0.5.0", previous: "v0.3.0" },
    });
    expect(s.notes).toEqual(["Yeni kart"]);
    expect(s.withoutNotes).toBe(1);
  });

  it("yeni sürüm yoksa güncel; indirme günde bir", async () => {
    const { u, state, advance } = setup({ newest: null });
    u.tick();
    u.tick();
    expect(state.fetched).toBe(1);
    expect(u.ozet().status).toBe("guncel");
    await new Promise((r) => setTimeout(r, 0));
    advance(24 * 60 * 60_000);
    u.tick();
    expect(state.fetched).toBe(2);
  });

  it("WORKSPACE_UPDATE_CHECK=off: günlük indirme yapılmaz", () => {
    let on = false;
    const { state } = setup();
    const u = new CoreUpdate({
      log,
      view: () => ({ current: "v0.4.0", previous: null, newest: null, journal: null }),
      autoFetch: () => on,
      fetch: async () => {
        state.fetched++;
      },
      bodies: () => [],
      busyManual: () => null,
      apply: () => {},
      recover: () => {},
    });
    u.tick();
    expect(state.fetched).toBe(0);
    on = true;
    u.tick();
    expect(state.fetched).toBe(1);
  });

  it("Güncelle: meşgulken bekler (neden görünür), boşalınca betiği başlatır", () => {
    const { u, applied, state } = setup();
    state.busy = "süren görev var";
    u.request("update");
    expect(u.tick()).toBe("ertelendi");
    expect(u.ozet()).toMatchObject({ status: "istendi", waiting: "süren görev var" });
    state.busy = null;
    expect(u.tick()).toBe("uygulandi");
    expect(applied).toEqual([["update", "v0.5.0"]]);
    expect(u.ozet().status).toBe("uygulaniyor");
  });

  it("koordinatörün süren turu en fazla 2 dk beklenir", () => {
    const { u, applied, state, advance } = setup();
    state.coordinatorBusy = "koordinatör çalışıyor";
    u.request("update");
    expect(u.tick()).toBe("ertelendi");
    advance(MANUAL_COORDINATOR_WAITING_MS + 1);
    expect(u.tick()).toBe("uygulandi");
    expect(applied.length).toBe(1);
  });

  it("önceki sürüme dön: hedef önceki sürüm; önceki yoksa istek düşer", () => {
    const a = setup();
    a.u.request("rollback");
    expect(a.u.ozet()).toMatchObject({ status: "istendi", target: "v0.3.0" });
    a.u.tick();
    expect(a.applied).toEqual([["rollback", "v0.3.0"]]);
    const b = setup({ previous: null });
    b.u.request("rollback");
    expect(b.u.tick()).toBe("yok");
    expect(b.applied).toEqual([]);
  });

  it("betiğin günlüğü başarısız/geri dönüldü derse 'olmadı' görünür; yeniden basınca dener", () => {
    const { u, v, applied, now } = setup();
    u.request("update");
    u.tick();
    v.journal = {
      id: "x",
      kind: "update",
      from: "v0.4.0",
      to: "v0.5.0",
      phase: "rolled-back",
      pid: 1,
      startedAt: new Date(now()).toISOString(),
    };
    expect(u.tick()).toBe("basarisiz");
    expect(u.ozet().status).toBe("basarisiz");
    u.request("update");
    u.tick();
    expect(applied.length).toBe(2);
  });

  it("betik hiç bitmezse zaman aşımında başarısız", () => {
    const { u, advance } = setup();
    u.request("update");
    u.tick();
    advance(CORE_APP_TIMEOUT_MS + 1);
    expect(u.tick()).toBe("basarisiz");
  });

  it("yarıda kalmış güncelleme: bir kez geri dönüş başlatır", () => {
    const { u, v, state } = setup();
    v.journal = {
      id: "j1",
      kind: "update",
      from: "v0.4.0",
      to: "v0.5.0",
      phase: "checking",
      pid: 99999,
      startedAt: "2026-12-06T09:00:00Z",
    };
    state.abandoned = true;
    expect(u.tick()).toBe("kurtariliyor");
    expect(u.tick()).not.toBe("kurtariliyor");
    expect(state.recovered).toBe(1);
  });

  it("bütünlük: açılışta ve saatte bir denetlenir; değişmişse özet söyler, 'Temiz sürüme dön' betiği başlatır", () => {
    let state: Integrity["state"] = "modified";
    let calls = 0;
    const integrity = (): Integrity => {
      calls++;
      return {
        state,
        version: "v0.4.0",
        changed: state === "modified" ? ["apps/web/src/x.tsx"] : [],
        signature: { ok: true, principal: "release@mensyn" },
        checkedAt: "2026-12-06T10:00:00.000Z",
      };
    };
    const { u, applied, advance } = setup({ newest: null }, integrity);
    expect(u.ozet().install).toEqual({ kind: "user", core: null });
    u.tick();
    expect(calls).toBe(1);
    expect(u.ozet().install?.core).toMatchObject({
      state: "modified",
      changed: ["apps/web/src/x.tsx"],
      restoring: false,
      signer: "release@mensyn",
    });
    u.tick();
    expect(calls).toBe(1);
    u.request("restore");
    expect(u.ozet().install?.core?.restoring).toBe(true);
    expect(u.tick()).toBe("uygulandi");
    expect(applied).toEqual([["restore", "v0.4.0"]]);
    // Geri yükleme sürerken sık denetlenir; temiz görülünce biter.
    state = "clean";
    advance(30_000);
    u.tick();
    expect(u.ozet().install?.core).toMatchObject({ state: "clean", restoring: false });
    advance(INTEGRITY_INTERVAL_MS);
    u.tick();
    expect(calls).toBe(3);
  });

  it("temizken 'Temiz sürüme dön' isteği bir şey yapmaz", () => {
    const integrity = (): Integrity => ({
      state: "clean",
      version: "v0.4.0",
      changed: [],
      signature: null,
      checkedAt: "x",
    });
    const { u, applied } = setup({ newest: null }, integrity);
    u.tick();
    u.request("restore");
    expect(u.tick()).toBe("yok");
    expect(applied).toEqual([]);
  });
});
