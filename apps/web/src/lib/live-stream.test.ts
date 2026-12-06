import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Tarayıcıdaki EventSource'un yerine: açılan adresleri ve dinleyicileri kaydeder.
class FakeSource {
  static acilan: FakeSource[] = [];
  kapali = false;
  dinleyici = new Map<string, ((e: { data: string }) => void)[]>();
  constructor(public url: string) {
    FakeSource.acilan.push(this);
  }
  addEventListener(event: string, f: (e: { data: string }) => void) {
    this.dinleyici.set(event, [...(this.dinleyici.get(event) ?? []), f]);
  }
  close() {
    this.kapali = true;
  }
  gonder(event: string, data: string) {
    for (const f of this.dinleyici.get(event) ?? []) f({ data });
  }
}

async function load() {
  vi.resetModules();
  return import("./live-stream");
}

describe("canli-akis: sistem ölçümü aynı bağlantıdan", () => {
  beforeEach(() => {
    FakeSource.acilan = [];
    vi.stubGlobal("EventSource", FakeSource);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("gösterge görünürken ?sistem=1 ile yeniden bağlanır, gizlenince parametresiz; tek bağlantı açık kalır", async () => {
    const { liveSubscriber, requestSystem } = await load();
    const approval: string[] = [];
    const system: string[] = [];
    const releaseApproval = liveSubscriber("onay", (v) => approval.push(v));
    expect(FakeSource.acilan.map((k) => k.url)).toEqual(["/api/live"]);

    const releaseSystem = liveSubscriber("sistem", (v) => system.push(v));
    const releaseRequest = requestSystem();
    expect(FakeSource.acilan.map((k) => k.url)).toEqual(["/api/live", "/api/live?sistem=1"]);
    expect(FakeSource.acilan[0]!.kapali).toBe(true);

    const newValue = FakeSource.acilan[1]!;
    newValue.gonder("onay", "3");
    newValue.gonder("sistem", '{"cpu":20}');
    expect(approval).toEqual(["3"]);
    expect(system).toEqual(['{"cpu":20}']);

    // eski bağlantıdan geç gelen olay yok sayılır
    FakeSource.acilan[0]!.gonder("onay", "9");
    expect(approval).toEqual(["3"]);

    // pencere gizlendi: sistem istenmez, rozetler için bağlantı parametresiz sürer
    releaseRequest();
    releaseRequest(); // iki kez bırakmak sayacı bozmaz
    expect(FakeSource.acilan.map((k) => k.url).at(-1)).toBe("/api/live");
    expect(newValue.kapali).toBe(true);
    expect(FakeSource.acilan.filter((k) => !k.kapali)).toHaveLength(1);

    releaseSystem();
    releaseApproval();
    expect(FakeSource.acilan.every((k) => k.kapali)).toBe(true);
  });

  it("yalnız gösterge varsa doğrudan ?sistem=1 ile açılır; son değer yeni aboneye bayat sistem değeri vermez", async () => {
    const { liveSubscriber, requestSystem } = await load();
    const releaseRequest = requestSystem();
    expect(FakeSource.acilan).toHaveLength(0);
    const release = liveSubscriber("sistem", () => {});
    expect(FakeSource.acilan.map((k) => k.url)).toEqual(["/api/live?sistem=1"]);
    FakeSource.acilan[0]!.gonder("sistem", '{"cpu":5}');
    releaseRequest();
    const incoming: string[] = [];
    const b2 = liveSubscriber("sistem", (v) => incoming.push(v));
    expect(incoming).toEqual([]);
    b2();
    release();
  });
});
