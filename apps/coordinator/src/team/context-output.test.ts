// Gerçek Claude Code /context çıktısı (v2.1.334, kısaltılmış liste) → döküm (#128).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseContextOutput, tokenCount } from "./context-output";

const example = readFileSync(join(__dirname, "context-output.sample.txt"), "utf8");

describe("/context çıktısı", () => {
  const c = parseContextOutput(`<local-command-stdout>${example}</local-command-stdout>`)!;

  it("başlık, model ve toplam", () => {
    expect(c.model).toBe("Opus 5.5");
    expect(c.modelId).toBe("claude-opus-5-5");
    expect(c.ozet).toBe("54.9k/400k tokens (14%)");
    expect([c.toplam, c.pencere, c.yuzde]).toEqual([54_900, 400_000, 14]);
    expect(c.kategoriBasligi).toBe("Estimated tokens by category");
  });

  it("10×10 ızgara: hücre glifi ve rengi Claude Code'daki gibi", () => {
    expect(c.izgara).toHaveLength(10);
    expect(c.izgara.every((s) => s.length === 10)).toBe(true);
    expect(c.izgara[0]![0]).toEqual({ g: "dolu", r: "#888888" });
    expect(c.izgara[0]![9]).toEqual({ g: "kismi", r: "#d77757" }); // Memory files: 33 token
    expect(c.izgara[9]!.slice(2).every((h) => h.g === "pay")).toBe(true);
    const count = (g: string) => c.izgara.flat().filter((h) => h.g === g).length;
    expect(count("bos") + count("pay") + count("dolu") + count("kismi")).toBe(100);
  });

  it("kategoriler: ad, değer, yüzde, renk, glif", () => {
    expect(c.kategoriler.map((k) => [k.ad, k.deger, k.oran])).toEqual([
      ["System prompt", "2.9k", "0.7%"],
      ["System tools", "20k", "5%"],
      ["MCP tools", "10k", "2%"],
      ["MCP server instructions", "3.3k", "0.8%"],
      ["Memory files", "33", "<0.1%"],
      ["Skills", "10k", "2%"],
      ["Messages", "8.7k", "2%"],
      ["Free space", "312.1k", "78%"],
      ["Autocompact buffer", "33k", "8%"],
    ]);
    const k = Object.fromEntries(c.kategoriler.map((x) => [x.ad, x]));
    expect(k["MCP tools"]).toMatchObject({ renk: "#0891b2", g: "dolu", token: 10_000 });
    expect(k["Skills"]!.renk).toBe("#ffc107");
    expect(k["Messages"]!.renk).toBe("#827dbd");
    expect(k["Free space"]!.g).toBe("bos");
    expect(k["Autocompact buffer"]!.g).toBe("pay");
  });

  it("notlar ve bölüm listeleri (grup, öğe, token)", () => {
    expect(c.notlar).toEqual([{ ad: "Auto-compact window", deger: "auto (400k tokens)" }]);
    expect(c.bolumler.map((b) => [b.baslik, b.ek])).toEqual([
      ["MCP tools", "/mcp (loaded on-demand)"],
      ["Memory files", "/memory"],
      ["Skills", "/skills"],
    ]);
    const mcp = c.bolumler[0]!;
    expect(mcp.gruplar.map((g) => g.ad)).toEqual(["Loaded", "Available"]);
    expect(mcp.gruplar[0]!.ogeler[0]).toEqual({
      ad: "mcp__claude_ai_Claude_Docs__batch",
      deger: "160 tokens",
    });
    expect(mcp.gruplar[1]!.ogeler[0]).toEqual({ ad: "mcp__claude_ai_Claude_Docs__create" });
    expect(c.bolumler[1]!.gruplar).toEqual([{ ogeler: [{ ad: "CLAUDE.md", deger: "33 tokens" }] }]);
    const skills = c.bolumler[2]!;
    expect(skills.gruplar.map((g) => g.ad)).toEqual(["User", "claude.ai sync", "Built-in"]);
    expect(skills.gruplar[0]!.ogeler.at(-1)).toEqual({ ad: "watch", deger: "< 20 tokens" });
  });

  it("Context usage yoksa null; token metinleri", () => {
    expect(parseContextOutput("<local-command-stdout>Compacted</local-command-stdout>")).toBeNull();
    expect([
      tokenCount("2.9k"),
      tokenCount("1m"),
      tokenCount("~330 tokens"),
      tokenCount("< 20"),
    ]).toEqual([2900, 1_000_000, 330, 20]);
  });
});

describe("oturum kaydında /context metni", () => {
  it("hafif özet ekip kaydına, tamamı contextTam'a; compact ikisini de düşürür", async () => {
    const { sessionSummary } = await import("./activity");
    const record = JSON.stringify({
      type: "system",
      subtype: "local_command",
      timestamp: "2026-12-03T01:38:00.000Z",
      content: `<local-command-stdout>${example}</local-command-stdout>`,
    });
    const o = sessionSummary([record]);
    expect(o.contextDump?.context).toMatchObject({
      time: "2026-12-03T01:38:00.000Z",
      total: 54_900,
      window: 400_000,
      model: "Opus 5.5",
      modelId: "claude-opus-5-5",
      memory: [{ name: "CLAUDE.md", token: 33 }],
    });
    expect(o.contextDump!.context!.categories[2]).toEqual({
      name: "MCP tools",
      token: 10_000,
      kind: "used",
      value: "10k",
      ratio: "2%",
      color: "#0891b2",
    });
    expect(JSON.stringify(o.contextDump)).not.toContain("izgara");
    expect(o.contextTam?.izgara).toHaveLength(10);
    expect(o.contextTam?.bolumler).toHaveLength(3);
    const later = sessionSummary([
      record,
      JSON.stringify({
        type: "system",
        subtype: "compact_boundary",
        compactMetadata: { trigger: "manual" },
      }),
    ]);
    expect(later.contextDump?.context).toBeUndefined();
    expect(later.contextTam).toBeUndefined();
  });
});

describe("/context: ertelenmiş satırlar ve sayımlar", () => {
  it("örnekte bölüm sayısı listeden sayılır", () => {
    const c = parseContextOutput(`<local-command-stdout>${example}</local-command-stdout>`)!;
    expect(c.bolumler.map((b) => [b.baslik, b.sayi])).toEqual([
      ["MCP tools", 10],
      ["Memory files", 1],
      ["Skills", 15],
    ]);
    expect(c.kategoriler.some((k) => k.ertelenmis)).toBe(false);
  });

  it("yüzdesiz (deferred) satır ve daraltılmış sayım satırları", () => {
    const grid = Array.from({ length: 3 }, () => "⛁ ".repeat(10).trimEnd());
    const text = [
      "Context usage",
      `${grid[0]}   Opus 5.5`,
      `${grid[1]}   194.1k/1m tokens (19%)`,
      `${grid[2]}   ⛁ Messages: 123.1k (12.3%)`,
      "                      ⛶ MCP tools (deferred): 406.8k",
      "                      ⛶ Free space: 772.4k (77.2%)",
      "",
      "40 MCP tools · /mcp (loaded on-demand)",
      "1 memory file · /memory",
      "/context all to expand",
    ].join("\n");
    const c = parseContextOutput(text)!;
    const d = c.kategoriler.find((k) => k.ad === "MCP tools (deferred)")!;
    expect(d).toMatchObject({ token: 406_800, oran: "", ertelenmis: true });
    expect(c.kategoriler.find((k) => k.ad === "Messages")).toMatchObject({ oran: "12.3%" });
    expect(c.bolumler.map((b) => [b.baslik, b.sayi, b.ek])).toEqual([
      ["MCP tools", 40, "/mcp (loaded on-demand)"],
      ["Memory files", 1, "/memory"],
    ]);
    expect(c.notlar).toEqual([]);
  });
});

describe("/context: Claude Code 2.1.334 başlığı", () => {
  it('"Context Usage" (büyük U, kalın) kayıttan okunur', async () => {
    const { sessionSummary } = await import("./activity");
    // 2.1.334'ün gerçek kaydındaki biçim: stdout etiketinden sonra boşluk ve kalın başlık.
    const content = `<local-command-stdout>${example.replace("Context usage", "Context Usage")}</local-command-stdout>`;
    expect(content).not.toContain("Context usage");
    const record = {
      type: "system",
      subtype: "local_command",
      content,
      timestamp: "2026-12-06T18:41:40.000Z",
      isMeta: false,
    };
    const s = sessionSummary(["", JSON.stringify(record)]);
    expect(s.contextDump?.context?.total).toBe(54_900);
    expect(s.contextTam?.kategoriler.length).toBeGreaterThan(0);
  });
});
