// Uçtan uca: oturum JSONL dosyası → JsonlKuyrugu → uyeAdimlari. Kartın canlı adım akışı son araç
// çağrılarını kısa Türkçe satırlarla, bitti/sürüyor bilgisiyle ve düzenlemede +/− satırla verir.
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  STEP_LIMIT,
  STEP_WINDOW_MS,
  JsonlQueue,
  stepText,
  toolView,
  commandSummary,
  memberSteps,
} from "./activity";

const T0 = Date.parse("2026-10-18T12:00:00.000Z");
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const line = (o: object) => `${JSON.stringify(o)}\n`;
const tool = (s: number, id: string, name: string, input: object) =>
  line({
    type: "assistant",
    timestamp: at(s),
    message: { content: [{ type: "tool_use", id, name, input }], stop_reason: "tool_use" },
  });
const result = (s: number, id: string) =>
  line({
    type: "user",
    timestamp: at(s),
    message: { content: [{ type: "tool_result", tool_use_id: id, content: "tamam" }] },
  });

const dir = mkdtempSync(join(tmpdir(), "etkinlik-adim-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const prompt = (s: number, text: string) =>
  line({ type: "user", timestamp: at(s), message: { content: text } });
/** Kartta görünen metin: biten adımda bitti metni. */
const visible = (a: { text: string; doneText?: string; done: boolean }) =>
  a.done ? (a.doneText ?? a.text) : a.text;

describe("canlı adım akışı", () => {
  it("iş alınca 'Çalışmaya başladı'; okunur özet, ham komut yok; düzenlemede dosya +/−", () => {
    const path = join(dir, "o.jsonl");
    const queue = new JsonlQueue();
    writeFileSync(
      path,
      prompt(0, "Yeni iş: fatura sayfasını düzelt") +
        tool(1, "t1", "Read", { file_path: "C:/w/src/db/invoices.ts" }) +
        result(2, "t1"),
    );
    // İş gelir gelmez başlangıç satırı (araç beklemeden).
    expect(memberSteps(queue.oku(path), true, T0 + 500).map(visible)[0]).toBe("Started working");
    appendFileSync(
      path,
      tool(2, "t1b", "Read", { file_path: "C:/w/src/db/a.ts" }) +
        tool(2, "t1c", "Read", { file_path: "C:/w/src/db/b.ts" }) +
        result(3, "t1b") +
        result(3, "t1c") +
        tool(3, "t2", "Edit", {
          file_path: "C:/w/src/api/billing.ts",
          old_string: "a\nb",
          new_string: "a\nb\nc\nd",
        }) +
        result(4, "t2") +
        tool(4, "t2b", "Edit", {
          file_path: "C:/w/src/api/billing.ts",
          old_string: "x",
          new_string: "y\nz",
        }) +
        result(4, "t2b") +
        tool(5, "t3", "Bash", { command: "npx vitest run", description: "Run unit tests" }),
    );
    const steps = memberSteps(queue.oku(path), true, T0 + 6_000);
    expect(steps.map((a) => [visible(a), a.done])).toEqual([
      ["Started working", true],
      ["Read 3 files", true],
      ["billing.ts", true],
      ["Command: npx vitest run", false],
    ]);
    // Aynı dosyadaki ardışık düzenlemeler toplanır.
    expect(steps[2]).toMatchObject({ added: 6, removed: 3, id: "t2" });
    expect(steps.map((a) => a.kind)).toEqual(["baslangic", "okuma", "dosya", "komut"]);

    // Komut biter, yeni adımlar gelir: en fazla ADIM_LIMIT, en eski düşer.
    appendFileSync(
      path,
      result(7, "t3") +
        tool(8, "t4", "Grep", { pattern: "billing" }) +
        result(9, "t4") +
        tool(10, "t5", "ToolSearch", { query: "x" }) + // iç araç akışa girmez
        tool(11, "t6", "Agent", { description: "Scan reels", run_in_background: true }),
    );
    const later = memberSteps(queue.oku(path), true, T0 + 12_000);
    expect(later).toHaveLength(STEP_LIMIT);
    expect(later.map(visible)).toEqual([
      "billing.ts",
      "Command: npx vitest run",
      "Searched the code",
      "Running a subagent",
    ]);
    expect(later.at(-1)?.done).toBe(false);

    // Terminal kapalıysa ya da adımlar pencereden eskiyse boş.
    expect(memberSteps(queue.oku(path), false, T0 + 12_000)).toEqual([]);
    expect(memberSteps(queue.oku(path), true, T0 + STEP_WINDOW_MS + 60_000)).toEqual([]);
  });

  it("adım metinleri kısa: komut, skill ve mesaj özetiyle", () => {
    expect(stepText("Write", { file_path: "/a/b/c.md", content: "1\n2\n3" })).toEqual({
      kind: "dosya",
      text: "c.md",
      tool: "Write",
      argument: "c.md",
      added: 3,
      removed: 0,
    });
    expect(stepText("Read", {}, 3)).toMatchObject({ doneText: "Read 3 files" });
    expect(stepText("WebFetch", { url: "https://example.com/x" }).text).toBe("Reading a web page");
    expect(
      stepText("SendMessage", {
        to: "koordinator [ab12cd]",
        message: "[workspace] Bağlam sayısı bitti, main'de.\nAyrıntı…",
      }),
    ).toEqual({
      kind: "mesaj",
      text: "Message → koordinator: Bağlam sayısı bitti, main'de.",
      tool: "SendMessage",
      argument: "koordinator",
    });
    expect(stepText("Skill", { skill: "emil-design-eng" })).toEqual({
      kind: "skill",
      text: "Skill: emil-design-eng",
      tool: "Skill",
      argument: "emil-design-eng",
    });
    expect(stepText("mcp__claude-in-chrome__navigate", {}).text).toBe("Working in the browser");
    expect(stepText("Bash", { command: "cd /c/x && calisma teslim 2>&1 | tail -8" }).text).toBe(
      "Command: calisma teslim",
    );
    expect(commandSummary("npm test")).toBe("npm test");
    // Yalnız atama olan parça atlanır, program yolu kısalır.
    expect(commandSummary("S=/c/x/y; cd $S && /c/a/b/electron.exe y.cjs")).toBe(
      "electron.exe y.cjs",
    );
    expect(commandSummary("L=/c/x/y F=2 python ciz.py --hizli")).toBe("python ciz.py --hizli");
    expect(commandSummary("cat > a.mts <<'EOF'")).toBe("cat a.mts");
    expect(commandSummary("npx vitest run apps/web/src/a.test.ts --reporter dot")).toBe(
      "npx vitest run…",
    );
  });

  it("kod görünümü: araç adı ve kısa argüman (Claude Code gibi)", () => {
    expect(toolView("Bash", { command: "cd /c/x && npm test 2>&1" })).toEqual({
      tool: "Bash",
      argument: "npm test",
    });
    expect(toolView("Read", { file_path: "C:/a/billing.ts" })).toEqual({
      tool: "Read",
      argument: "billing.ts",
    });
    expect(toolView("Grep", { pattern: "adim" })).toEqual({ tool: "Grep", argument: '"adim"' });
    expect(toolView("WebFetch", { url: "https://docs.x.com/a?b" }).argument).toBe("docs.x.com");
    expect(toolView("mcp__claude-in-chrome__navigate", {})).toEqual({
      tool: "Chrome",
      argument: "navigate",
    });
    expect(stepText("Read", { file_path: "/a/c.ts" }, 3)).toMatchObject({
      tool: "Read",
      argument: "c.ts",
      count: 3,
    });
    expect(stepText("Read", { file_path: "/a/c.ts" })).not.toHaveProperty("sayi");
  });
});
