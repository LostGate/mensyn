import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { ChatConverter, toolSummary, teamMessage } from "./chat-converter";

const m = (x: unknown) => x as SDKMessage;
const stream = (event: unknown) => m({ type: "stream_event", event, parent_tool_use_id: null });

function converter() {
  let n = 0;
  return new ChatConverter(
    () => `id${++n}`,
    () => new Date("2026-09-27T10:00:00Z"),
  );
}

describe("SohbetCevirici", () => {
  it("akışı parça parça verir, sonunda tam öğe; tam mesajdaki metni tekrarlamaz", () => {
    const c = converter();
    expect(c.convert(stream({ type: "message_start", message: { id: "msg1" } }))).toEqual([
      { k: "durum", calisiyor: true },
    ]);
    expect(
      c.convert(
        stream({
          type: "content_block_start",
          index: 0,
          content_block: { type: "text", text: "" },
        }),
      ),
    ).toMatchObject([{ k: "oge", oge: { id: "id1", kind: "asistan", done: false } }]);
    expect(
      c.convert(
        stream({
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: "Mer" },
        }),
      ),
    ).toEqual([{ k: "parca", id: "id1", metin: "Mer" }]);
    c.convert(
      stream({
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: "haba" },
      }),
    );
    expect(c.convert(stream({ type: "content_block_stop", index: 0 }))).toMatchObject([
      { k: "oge", oge: { id: "id1", text: "Merhaba", done: true } },
    ]);
    const full = c.convert(
      m({
        type: "assistant",
        parent_tool_use_id: null,
        message: { id: "msg1", content: [{ type: "text", text: "Merhaba" }] },
      }),
    );
    expect(full).toEqual([]);
  });

  it("düşünme bloğunu akışla verir, bitince süresiyle kapatır; tam mesajda tekrarlamaz", () => {
    let t = Date.parse("2026-09-27T10:00:00Z");
    let n = 0;
    const c = new ChatConverter(
      () => `id${++n}`,
      () => new Date(t),
    );
    c.convert(stream({ type: "message_start", message: { id: "msg1" } }));
    expect(
      c.convert(
        stream({
          type: "content_block_start",
          index: 0,
          content_block: { type: "thinking", thinking: "" },
        }),
      ),
    ).toEqual([
      { k: "durum", calisiyor: true, eylem: "Düşünüyor" },
      {
        k: "oge",
        oge: {
          id: "id1",
          at: "2026-09-27T10:00:00.000Z",
          kind: "dusunme",
          text: "",
          done: false,
        },
      },
    ]);
    expect(
      c.convert(
        stream({
          type: "content_block_delta",
          index: 0,
          delta: { type: "thinking_delta", thinking: "**Plan**" },
        }),
      ),
    ).toEqual([{ k: "parca", id: "id1", metin: "**Plan**" }]);
    // İmza parçası metne eklenmez.
    expect(
      c.convert(
        stream({ type: "content_block_delta", index: 0, delta: { type: "signature_delta" } }),
      ),
    ).toEqual([]);
    t += 4_260;
    expect(c.convert(stream({ type: "content_block_stop", index: 0 }))).toEqual([
      {
        k: "oge",
        oge: {
          id: "id1",
          at: "2026-09-27T10:00:00.000Z",
          kind: "dusunme",
          text: "**Plan**",
          done: true,
          seconds: 4.3,
        },
      },
      { k: "durum", calisiyor: true },
    ]);
    expect(
      c.convert(
        m({
          type: "assistant",
          parent_tool_use_id: null,
          message: { id: "msg1", content: [{ type: "thinking", thinking: "**Plan**" }] },
        }),
      ),
    ).toEqual([]);
    // Akışsız gelen düşünme süresiz, kapalı öğe olur.
    expect(
      c.convert(
        m({
          type: "assistant",
          parent_tool_use_id: null,
          message: { id: "msg2", content: [{ type: "thinking", thinking: "Kısa" }] },
        }),
      ),
    ).toMatchObject([{ k: "oge", oge: { kind: "dusunme", text: "Kısa", done: true } }]);
  });

  it("araç çağrısını özetler, sonucu aynı öğeye ekler", () => {
    const c = converter();
    const [start] = c.convert(
      m({
        type: "assistant",
        parent_tool_use_id: null,
        message: {
          id: "msg2",
          content: [
            { type: "tool_use", id: "tu1", name: "Bash", input: { command: "git status" } },
          ],
        },
      }),
    );
    expect(start).toMatchObject({
      k: "oge",
      oge: { id: "arac-tu1", kind: "arac", summary: "git status" },
    });
    const [done] = c.convert(
      m({
        type: "user",
        parent_tool_use_id: null,
        message: {
          role: "user",
          content: [{ type: "tool_result", tool_use_id: "tu1", is_error: true, content: "hata!" }],
        },
      }),
    );
    expect(done).toMatchObject({ k: "oge", oge: { id: "arac-tu1", error: true } });
    expect((done as { oge: { detail: string } }).oge.detail).toContain("hata!");
  });

  it("ekipten gelen mesajı tanır (origin ve sarmalayıcı)", () => {
    const c = converter();
    expect(
      c.convert(
        m({
          type: "user",
          parent_tool_use_id: null,
          origin: { kind: "peer", from: "uds:x", name: "arge", body: "rapor hazır" },
          message: { role: "user", content: "..." },
        }),
      ),
    ).toMatchObject([{ k: "oge", oge: { kind: "ekip", from: "arge", text: "rapor hazır" } }]);
    expect(
      c.convert(
        m({
          type: "user",
          parent_tool_use_id: null,
          message: {
            role: "user",
            content:
              'Another session sent:\n<cross-session-message from="uds:y" from-name="mekanik">\nrender tamam\n</cross-session-message>',
          },
        }),
      ),
    ).toMatchObject([{ k: "oge", oge: { kind: "ekip", from: "mekanik", text: "render tamam" } }]);
  });

  it("kendi mesajlarımızın yansımasını (isReplay) atlar", () => {
    const c = converter();
    expect(
      c.convert(
        m({
          type: "user",
          isReplay: true,
          parent_tool_use_id: null,
          message: { role: "user", content: "rapor ne durumda?" },
        }),
      ),
    ).toEqual([]);
  });

  it("alt ajan mesajlarını atlar; durum ve oturum olaylarını verir", () => {
    const c = converter();
    expect(
      c.convert(m({ type: "assistant", parent_tool_use_id: "tu9", message: { content: [] } })),
    ).toEqual([]);
    expect(c.convert(m({ type: "system", subtype: "init", session_id: "s1" }))).toEqual([
      { k: "oturum", id: "s1" },
    ]);
    expect(
      c.convert(m({ type: "system", subtype: "session_state_changed", state: "idle" })),
    ).toEqual([{ k: "durum", calisiyor: false }]);
    expect(c.convert(m({ type: "result", subtype: "error_during_execution" }))).toMatchObject([
      { k: "durum", calisiyor: false },
      { k: "oge", oge: { kind: "sistem" } },
    ]);
  });
});

describe("yardımcılar", () => {
  it("araç özetleri", () => {
    expect(toolSummary("SendMessage", { to: "arge", message: "fiyatları bul\nayrıntı" })).toBe(
      "@arge: fiyatları bul",
    );
    expect(toolSummary("Read", { file_path: "C:/a.txt" })).toBe("C:/a.txt");
  });
  it("sarmalayıcı yoksa null", () => {
    expect(teamMessage("düz metin")).toBeNull();
  });
});
