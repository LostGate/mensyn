import { describe, expect, it } from "vitest";
import { view, currentActivity, newMessages, newDeliveries, type TeamActivity } from "./status";

const now = Date.parse("2026-09-27T12:00:00Z");
const z = new Date(now - 1000).toISOString();

const activity = (members: TeamActivity["members"], extra: Partial<TeamActivity> = {}) => ({
  updated: z,
  members: members,
  ...extra,
});

describe("gorunum", () => {
  it("eski ya da eksik kayıtta bilinmiyor", () => {
    expect(view(null, "calisan1", now)).toBe("bilinmiyor");
    const old = { updated: new Date(now - 60_000).toISOString(), members: {} };
    expect(view(old, "calisan1", now)).toBe("bilinmiyor");
  });

  it("kapalı, boşta, çalışıyor ve onay ayrımı", () => {
    const e = activity({
      a: { open: false, running: false, lastOutput: null },
      b: { open: true, running: false, lastOutput: null },
      c: { open: true, running: true, lastOutput: z },
      d: { open: true, running: false, lastOutput: z, action: { kind: "okuyor", time: z } },
      e: { open: true, running: true, lastOutput: z, action: { kind: "onay", time: z } },
    });
    expect(["a", "b", "c", "d", "e", "yok"].map((id) => view(e, id, now))).toEqual([
      "kapali",
      "bosta",
      "calisiyor",
      "calisiyor",
      "onay",
      "kapali",
    ]);
  });

  it("şu an satırı eylemi Türkçe anlatır", () => {
    const e = activity({
      a: {
        open: true,
        running: true,
        lastOutput: z,
        action: { kind: "yaziyor", detail: "cizim.ts", time: z },
      },
      b: {
        open: true,
        running: true,
        lastOutput: z,
        action: { kind: "mesaj", recipient: "calisan6", time: z },
      },
    });
    expect(currentActivity(e, "a", now)).toBe("Yazıyor: cizim.ts");
    expect(currentActivity(e, "b", now)).toBe("Mesaj yazıyor: Çalışan 6");
    expect(currentActivity(e, "b", now, { calisan6: "Mochi" })).toBe("Mesaj yazıyor: Mochi");
    expect(currentActivity(null, "a", now)).toBe("Durum bilinmiyor");
  });
});

describe("olaylar", () => {
  it("her mesajı bir kez ve yalnızca bilinen üyeler arasında uçurur", () => {
    const seen = new Set<string>();
    const valid = new Set(["calisan1", "calisan6"]);
    const m = [
      { id: "1", sender: "calisan1", recipient: "calisan6", time: z },
      { id: "2", sender: "calisan1", recipient: "uds:pipe-x", time: z },
    ];
    expect(newMessages(m, seen, valid).map((x) => x.id)).toEqual(["1"]);
    expect(newMessages(m, seen, valid)).toEqual([]);
  });

  it("sonTeslim değişen üyeye parıltı", () => {
    const a = activity({ x: { open: true, running: false, lastOutput: null, lastDelivery: "t1" } });
    const b = activity({ x: { open: true, running: false, lastOutput: null, lastDelivery: "t2" } });
    expect(newDeliveries(null, b)).toEqual([]);
    expect(newDeliveries(a, a)).toEqual([]);
    expect(newDeliveries(a, b)).toEqual(["x"]);
  });
});
