import { describe, expect, it } from "vitest";
import {
  toolVerb,
  toolTarget,
  toolCommand,
  toolLineCount,
  groupSummary,
  satirFarki,
  type ToolItem,
} from "./tool-steps";

const tool = (name: string, summary: string, input?: unknown, result?: string): ToolItem => ({
  id: `${name}-${summary}`,
  at: "2026-10-30T10:00:00Z",
  kind: "arac",
  name: name,
  summary: summary,
  text: "",
  ...(input !== undefined
    ? {
        detail:
          JSON.stringify(input, null, 2) + (result !== undefined ? `\n\n— sonuç —\n${result}` : ""),
      }
    : {}),
});

describe("araç adımları", () => {
  it("ortak baş/son satırları düşerek değişen satırları sayar", () => {
    expect(satirFarki("a\nb\nc", "a\nB\nc")).toEqual({ add: 1, del: 1 });
    expect(satirFarki("a\nc", "a\nb\nc")).toEqual({ add: 1, del: 0 });
    expect(satirFarki("", "x\ny")).toEqual({ add: 2, del: 0 });
  });

  it("Edit/Write için +n −n, sonuç ekli ayrıntıda da", () => {
    const e = tool("Edit", "C:/w/ortak.md", { old_string: "x", new_string: "y\nz" }, "ok");
    expect(toolLineCount(e)).toEqual({ add: 2, del: 1 });
    expect(toolLineCount(tool("Write", "a.md", { content: "1\n2\n3" }))).toEqual({
      add: 3,
      del: 0,
    });
    expect(toolLineCount(tool("Read", "a.md", { file_path: "a.md" }))).toBeNull();
    // Kesik JSON: sayı yok.
    expect(toolLineCount({ ...e, detail: '{"old_string": "x' })).toBeNull();
  });

  it("fiil ve hedef: dosya işinde dosya adı, komutta fiil yok", () => {
    expect(toolVerb("Edit")).toBe("Düzenlendi");
    expect(toolVerb("Bash")).toBe("");
    expect(toolTarget(tool("Read", "C:\\w\\veri\\oyun.md"))).toBe("oyun.md");
    expect(toolTarget(tool("Bash", "Testleri çalıştır"))).toBe("Testleri çalıştır");
    expect(toolCommand(tool("Bash", "Testler", { command: "npm test" }, "geçti"))).toBe("npm test");
    expect(toolCommand(tool("Read", "a.md", { file_path: "a.md" }))).toBeNull();
  });

  it("grup özeti türleri sayar, aynı dosyayı bir kez sayar", () => {
    const o = groupSummary([
      tool("Edit", "a.md", { old_string: "x", new_string: "y" }),
      tool("Edit", "a.md", { old_string: "p", new_string: "q\nr" }),
      tool("Read", "b.md"),
      tool("Bash", "test"),
      tool("Bash", "lint"),
      tool("Grep", "foo"),
      tool("SendMessage", "@x: y"),
    ]);
    expect(o).toEqual({
      metin:
        "1 dosya düzenlendi, 1 dosya okundu, 2 komut çalıştırıldı, 1 arama yapıldı, 1 araç kullanıldı",
      add: 3,
      del: 2,
    });
  });

  it("reddedilen ya da hata veren araç özetten düşer, ayrı sayılır", () => {
    const denied = {
      ...tool("Write", "b.txt", { file_path: "b.txt", content: "b" }, "denied"),
      error: true,
    };
    expect(
      groupSummary([tool("Write", "a.txt", { file_path: "a.txt", content: "a" }), denied]),
    ).toEqual({
      metin: "1 dosya düzenlendi, 1 başarısız",
      add: 1,
      del: 0,
    });
    expect(groupSummary([denied])).toEqual({ metin: "1 başarısız", add: 0, del: 0 });
  });
});
