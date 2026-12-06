import { describe, expect, it } from "vitest";
import type { MeetingPending } from "@workspace/db";
import { notificationKind, payloadFor } from "../push";
import { WAITING_MS, PendingNotifier, notificationText } from "./pending-notice";

const T0 = Date.parse("2026-10-30T10:00:00Z");
const b = (key: string, sec: number, turn: MeetingPending["kind"] = "soru") =>
  ({
    anahtar: key,
    time: new Date(T0 + sec * 1000).toISOString(),
    project: null,
    sender: { id: "calisan1", name: "Pixel" },
    summary: "Commit'leyeyim mi?",
    kind: turn,
    role: "calisan1",
    text: null,
  }) as MeetingPending;

describe("bekleyen bildirimi", () => {
  it("açılışta bekleyen bildirilmez; yeni bekleyen BEKLEME_MS sürünce bir kez", () => {
    const g = new PendingNotifier();
    expect(g.selection([b("eski", 0)], T0 + 60_000)).toEqual([]);
    const fresh = b("yeni", 60);
    expect(g.selection([b("eski", 0), fresh], T0 + 61_000)).toEqual([]);
    expect(g.selection([b("eski", 0), fresh], T0 + 60_000 + WAITING_MS)).toEqual([fresh]);
    expect(g.selection([b("eski", 0), fresh], T0 + 200_000)).toEqual([]);
  });

  it("onay kartı sayılmaz (kendi bildirimi var)", () => {
    const g = new PendingNotifier();
    g.selection([], T0);
    expect(g.selection([b("k", 0, "onay-karti")], T0 + 60_000)).toEqual([]);
  });

  it("push yükü Toplantı sayfasını açar, tür soru", () => {
    const text = notificationText(b("x", 0));
    expect(payloadFor(text, [], 7)).toEqual({
      title: "Waiting for you: Pixel",
      body: "Commit'leyeyim mi?",
      url: "/toplanti",
      tag: "ws-7",
    });
    expect(notificationKind(text, [])).toBe("soru");
  });
});
