import { describe, expect, it } from "vitest";
import { parseLiveUpdateRecord, parseVersionSummary } from "./live-update-record";

describe("canlı güncelleme kaydı", () => {
  it("reads an old-format record with new keys", () => {
    const r = parseLiveUpdateRecord(
      JSON.stringify({ durum: "basarisiz", commit: "a", mesaj: "m", zaman: "t" }),
    );
    expect(r).toEqual({ status: "basarisiz", commit: "a", message: "m", time: "t" });
  });
  it("reads an old-format version summary with new keys", () => {
    const v = parseVersionSummary(
      JSON.stringify({
        durum: "hazir",
        calisan: "a",
        hedef: "b",
        bekleme: null,
        zaman: "t",
        notlar: ["x"],
        notsuz: 2,
      }),
    );
    expect(v).toEqual({
      status: "hazir",
      running: "a",
      target: "b",
      waiting: null,
      time: "t",
      notes: ["x"],
      withoutNotes: 2,
    });
  });
  it("reads a new-format record and rejects garbage", () => {
    expect(parseLiveUpdateRecord('{"status":"basarili","time":"t"}')).toEqual({
      status: "basarili",
      time: "t",
    });
    expect(parseLiveUpdateRecord("{")).toBeNull();
    expect(parseLiveUpdateRecord(undefined)).toBeNull();
  });
});
