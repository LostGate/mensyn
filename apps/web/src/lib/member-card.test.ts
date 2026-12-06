import { describe, expect, it } from "vitest";
import {
  GAP_MS,
  activeDuration,
  dailyDuration,
  recordSummary,
  durationText,
  timeline,
} from "./member-card";

const ts = (iso: string) => new Date(iso).toISOString();
const assistant = (time: string, tools: object[]) =>
  JSON.stringify({ type: "assistant", timestamp: ts(time), message: { content: tools } });
const user = (time: string, text: string) =>
  JSON.stringify({ type: "user", timestamp: ts(time), message: { content: text } });

describe("üye kartı: oturum kaydı özeti", () => {
  const lines = [
    user(
      "2026-10-07T10:00:00",
      '<cross-session-message from="x" from-name="koordinator">\nOfis için kart yap\nayrıntı</cross-session-message>',
    ),
    assistant("2026-10-07T10:01:00", [
      { type: "tool_use", name: "Read", input: { file_path: "C:/a/b.ts" } },
      { type: "tool_use", name: "Edit", input: { file_path: "C:/a/sahne.tsx" } },
    ]),
    assistant("2026-10-07T10:02:00", [
      {
        type: "tool_use",
        name: "Write",
        input: { file_path: "C:\\Workspace\\p\\teslim\\rapor.pdf" },
      },
      {
        type: "tool_use",
        name: "Bash",
        input: { command: "npm test", description: "Testleri çalıştır" },
      },
      {
        type: "tool_use",
        name: "SendMessage",
        input: { to: "koordinator", summary: "Kart hazır" },
      },
    ]),
    "bozuk satır {",
    JSON.stringify({
      type: "assistant",
      timestamp: ts("2026-10-07T10:03:00"),
      isSidechain: true,
      message: { content: [{ type: "tool_use", name: "Edit", input: { file_path: "x" } }] },
    }),
  ];
  const o = recordSummary(lines);

  it("gelen işi, düzenlemeyi, yazmayı, komutu ve mesajı çıkarır; okumayı ve yan zinciri atlar", () => {
    expect(o.olaylar.map((x) => x.tur)).toEqual(["is", "duzenle", "yaz", "komut", "mesaj"]);
    expect(o.olaylar[0]!.metin).toBe("@koordinator: Ofis için kart yap");
    expect(o.olaylar[1]!.metin).toBe("sahne.tsx düzenlendi");
    expect(o.olaylar[3]!.metin).toBe("Testleri çalıştır");
    expect(o.olaylar[4]!.metin).toBe("@koordinator: Kart hazır");
    expect(o.yazilanlar).toEqual(["C:\\Workspace\\p\\teslim\\rapor.pdf"]);
    expect(o.zamanlar).toHaveLength(3);
  });

  it("zaman çizelgesi en yeniden başlar, art arda aynı olayları toplar", () => {
    const z = timeline([
      { tur: "duzenle", metin: "a.ts düzenlendi", zaman: 1 },
      { tur: "duzenle", metin: "a.ts düzenlendi", zaman: 2 },
      { tur: "komut", metin: "test", zaman: 3 },
    ]);
    expect(z.map((x) => [x.metin, x.adet])).toEqual([
      ["test", 1],
      ["a.ts düzenlendi", 2],
    ]);
  });
});

describe("üye kartı: çalışma süresi", () => {
  it("kısa boşlukları toplar, uzun arayı saymaz", () => {
    const t0 = Date.parse("2026-10-07T09:00:00");
    const z = [
      t0,
      t0 + 60_000,
      t0 + 120_000,
      t0 + 120_000 + GAP_MS + 1,
      t0 + 120_000 + GAP_MS + 61_000,
    ];
    expect(activeDuration(z, t0, t0 + 3_600_000)).toBe(120_000 + 60_999);
  });

  it("son 7 günü eskiden yeniye verir, bugün sonda", () => {
    const now = Date.parse("2026-10-07T18:00:00");
    const today = Date.parse("2026-10-07T10:00:00");
    const yesterday = Date.parse("2026-10-06T10:00:00");
    const g = dailyDuration([yesterday, yesterday + 60_000, today, today + 120_000], now);
    expect(g).toHaveLength(7);
    expect(g[6]).toBe(120_000);
    expect(g[5]).toBe(60_000);
    expect(g.slice(0, 5).every((x) => x === 0)).toBe(true);
  });

  it("süre metni", () => {
    expect(durationText(0)).toBe("0 dk");
    expect(durationText(45 * 60_000)).toBe("45 dk");
    expect(durationText(200 * 60_000)).toBe("3 sa 20 dk");
    expect(durationText(120 * 60_000)).toBe("2 sa");
  });
});
