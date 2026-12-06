import { describe, expect, it } from "vitest";
import { parsePendingCoordinator } from "./pending-coordinator";

describe("bekleyen koordinatör mesajları", () => {
  it("eski alan adlı kayıt yeni adlarla okunur", () => {
    const list = parsePendingCoordinator([
      { tur: "bildirim", kimden: "", metin: "m", zaman: 5, sessiz: true },
      { kimden: "arge", metin: "x", zaman: 6 },
    ]);
    expect(list).toEqual([
      { kind: "bildirim", from: "", text: "m", time: 5, silent: true },
      { from: "arge", text: "x", time: 6 },
    ]);
    expect(parsePendingCoordinator([{ from: "a", text: "b", time: 1 }])).toEqual([
      { from: "a", text: "b", time: 1 },
    ]);
    expect(parsePendingCoordinator("x")).toEqual([]);
  });
});
