import { describe, expect, it } from "vitest";
import { contextDump, sessionSummary } from "./activity";

// Bağlam dökümü (ekip kartı halka paneli): yalnız konuşma kaydındaki kesin değerler.
const assistant = (time: string, usage: Record<string, number>) =>
  JSON.stringify({
    type: "assistant",
    timestamp: time,
    message: { model: "claude-opus-5-5", content: [{ type: "text", text: "tamam" }], usage },
  });

const context = (time: string) =>
  JSON.stringify({
    type: "system",
    subtype: "local_command",
    timestamp: time,
    content: "<local-command-stdout>## Context Usage</local-command-stdout>",
    contextUsage: {
      total_tokens: 53805,
      raw_max_tokens: 1000000,
      categories: [
        { name: "System prompt", tokens: 22125, kind: "used" },
        { name: "Messages", tokens: 13977, kind: "used" },
        { name: "Free space", tokens: 913195, kind: "free" },
      ],
      memory_files: [{ path: "C:\\Workspace\\sistem\\CLAUDE.md", tokens: 1200 }],
    },
  });

describe("bağlam dökümü", () => {
  it("son isteğin kullanımı: okunan, yazılan, giriş, çıktı", () => {
    const o = sessionSummary([
      assistant("2026-12-03T10:00:00Z", {
        input_tokens: 5,
        cache_read_input_tokens: 100,
        output_tokens: 1,
      }),
      assistant("2026-12-03T10:01:00Z", {
        input_tokens: 2,
        cache_read_input_tokens: 37860,
        cache_creation_input_tokens: 3281,
        output_tokens: 329,
      }),
    ]);
    expect(o.context).toBe(2 + 37860 + 3281);
    expect(o.contextDump?.son).toEqual({
      cacheRead: 37860,
      cacheWritten: 3281,
      input: 2,
      output: 329,
      time: "2026-12-03T10:01:00Z",
    });
    expect(o.contextDump?.context).toBeUndefined();
  });

  it("/context kaydı Claude Code'un yazdığı gibi alınır", () => {
    const o = sessionSummary([
      assistant("2026-12-03T10:00:00Z", { input_tokens: 2, cache_read_input_tokens: 50000 }),
      context("2026-12-03T10:02:00Z"),
    ]);
    const c = o.contextDump?.context;
    expect(c?.total).toBe(53805);
    expect(c?.window).toBe(1000000);
    expect(c?.categories).toEqual([
      { name: "System prompt", token: 22125, kind: "used" },
      { name: "Messages", token: 13977, kind: "used" },
      { name: "Free space", token: 913195, kind: "free" },
    ]);
    expect(c?.memory).toEqual([{ name: "sistem/CLAUDE.md", token: 1200 }]);
  });

  it("compact sonrası eski döküm düşer", () => {
    const o = sessionSummary([
      assistant("2026-12-03T10:00:00Z", { input_tokens: 2, cache_read_input_tokens: 50000 }),
      context("2026-12-03T10:02:00Z"),
      JSON.stringify({
        type: "system",
        subtype: "compact_boundary",
        compactMetadata: { trigger: "manual" },
      }),
    ]);
    expect(o.contextDump).toBeUndefined();
    expect(o.context).toBeNull();
  });

  it("kategorisiz kayıt döküm sayılmaz", () => {
    expect(contextDump({ total_tokens: 5 }, "z")).toBeNull();
  });
});
