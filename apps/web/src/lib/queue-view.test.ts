import { describe, expect, it } from "vitest";
import type { QueueItem } from "@workspace/db";
import { groupQueue, memberState, positionForMove } from "./queue-view";

function item(no: number, status: QueueItem["status"], position = no, finishedAt?: string) {
  return {
    id: `id${no}`,
    no,
    text: `görev ${no}`,
    projectId: null,
    position,
    status,
    summary: null,
    createdAt: "2026-09-27T00:00:00.000Z",
    startedAt: null,
    finishedAt: finishedAt ?? null,
  } satisfies QueueItem;
}

describe("groupQueue", () => {
  it("durumlara ayırır, iptali atar, bekleyenleri konuma göre sıralar", () => {
    const g = groupQueue([
      item(1, "bekliyor", 5),
      item(2, "bekliyor", 1),
      item(3, "suruyor"),
      item(4, "bitti", 4, "2026-09-27T01:00:00Z"),
      item(5, "bitti", 5, "2026-09-27T02:00:00Z"),
      item(6, "iptal"),
      item(7, "takildi"),
      item(8, "onay_bekliyor"),
    ]);
    expect(g.waiting.map((i) => i.no)).toEqual([2, 1]);
    expect(g.running.map((i) => i.no)).toEqual([3]);
    expect(g.done.map((i) => i.no)).toEqual([5, 4]);
    expect(g.stuck.map((i) => i.no)).toEqual([7]);
    expect(g.approval.map((i) => i.no)).toEqual([8]);
  });
});

describe("positionForMove", () => {
  const list = [item(1, "bekliyor", 1), item(2, "bekliyor", 2), item(3, "bekliyor", 3)];
  it("başa, araya ve sona taşır", () => {
    expect(positionForMove(list, "id3", 0)).toBe(0);
    expect(positionForMove(list, "id1", 1)).toBe(2.5);
    expect(positionForMove(list, "id1", 2)).toBe(4);
    expect(positionForMove(list, "id3", 1)).toBe(1.5);
  });
  it("yer değişmiyorsa ya da görev yoksa null", () => {
    expect(positionForMove(list, "id2", 1)).toBeNull();
    expect(positionForMove(list, "yok", 0)).toBeNull();
  });
});

describe("memberState", () => {
  const now = Date.parse("2026-09-27T10:00:00Z");
  const activity = {
    updated: "2026-09-27T09:59:55Z",
    members: {
      koordinator: { running: true, lastOutput: "2026-09-27T09:59:54Z", open: true },
      calisan1: { running: false, lastOutput: null, open: true },
      calisan4: { running: false, lastOutput: null, open: false },
    },
  };
  it("etkinlikten durum çıkarır", () => {
    expect(memberState(activity, "koordinator", now)).toBe("calisiyor");
    expect(memberState(activity, "calisan1", now)).toBe("bosta");
    expect(memberState(activity, "calisan4", now)).toBe("kapali");
    expect(memberState(activity, "calisan6", now)).toBe("kapali");
  });
  it("kayıt yoksa ya da bayatsa bilinmiyor", () => {
    expect(memberState(null, "koordinator", now)).toBe("bilinmiyor");
    expect(memberState(activity, "koordinator", now + 60_000)).toBe("bilinmiyor");
  });
});
