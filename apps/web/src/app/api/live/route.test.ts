import { afterEach, describe, expect, it, vi } from "vitest";

// Rozet imzaları sabit: yalnız sistem olayının bağlanıp bırakılması denenir.
vi.mock("@workspace/db", () => ({
  unreadMap: () => ({}),
  unreadSignature: () => "o",
  lastResultItem: () => null,
  todoSignature: () => "y",
}));
vi.mock("@/lib/db", () => ({ getDb: () => ({}) }));
vi.mock("@/lib/approvals", () => ({ pendingApproval: () => 0, approvalSignature: () => "0" }));
vi.mock("@/lib/team-pending", () => ({ teamPending: () => [] }));
vi.mock("@/lib/meeting-data", () => ({
  pendingSummary: () => ({ imza: "t", sayi: 0, liste: [] }),
}));
vi.mock("@/lib/usage", () => ({
  getUsageView: () => ({ session: { percent: 1 }, week: { percent: 2 } }),
  usageSetting: () => "k",
}));

const subscriber = vi.fn();
const release = vi.fn();
let publish: ((o: unknown) => void) | undefined;
vi.mock("@/lib/system-meter", () => ({
  systemMeter: () => ({
    history: () => [{ t: 1, cpu: 10 }],
    subscribe: (f: (o: unknown) => void) => {
      subscriber();
      publish = f;
      return release;
    },
  }),
  rename: (o: unknown) => o,
}));

const { GET } = await import("./route");

async function read(res: Response, ms = 50) {
  const reader = res.body!.getReader();
  let text = "";
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const r = await Promise.race([
      reader.read(),
      new Promise<null>((ok) => setTimeout(() => ok(null), 10)),
    ]);
    if (r && !r.done) text += new TextDecoder().decode(r.value);
  }
  reader.releaseLock();
  return text;
}

describe("/api/live sistem olayı", () => {
  afterEach(() => {
    subscriber.mockClear();
    release.mockClear();
    publish = undefined;
  });

  it("parametresiz bağlantı örnekleyiciye abone olmaz (gizli pencere: örnekleme yok)", async () => {
    const open = new AbortController();
    const res = GET(new Request("http://x/api/live", { signal: open.signal }));
    const text = await read(res);
    expect(text).toContain("event: onay");
    expect(text).not.toContain("event: sistem");
    expect(subscriber).not.toHaveBeenCalled();
    open.abort();
  });

  it("?sistem=1: geçmişi ve her örneği gönderir, bağlantı kapanınca aboneliği bırakır", async () => {
    const open = new AbortController();
    const res = GET(new Request("http://x/api/live?sistem=1", { signal: open.signal }));
    expect(subscriber).toHaveBeenCalledTimes(1);
    publish?.({ t: 2, cpu: 33 });
    const text = await read(res);
    expect(text).toContain('event: sistem-gecmis\ndata: [{"t":1,"cpu":10}]');
    expect(text).toContain('event: sistem\ndata: {"t":2,"cpu":33}');
    open.abort();
    expect(release).toHaveBeenCalledTimes(1);
  });
});
