// Uçtan uca: oturum JSONL'i → JsonlKuyrugu → uyeEylemi. Çalışan Ali'ye düz metinle soru sorup
// turunu bitirince "boşta" değil "cevap" (Cevabınızı bekliyor); Ali yazınca, ekip mesajı gelince
// ya da kesintide temizlenir.
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { PENDING, JsonlQueue, sessionSummary, memberAction } from "./activity";

const T0 = Date.parse("2026-10-22T18:00:00.000Z");
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const line = (o: object) => `${JSON.stringify(o)}\n`;
const prompt = (s: number, content: string, isMeta = false) =>
  line({ type: "user", timestamp: at(s), ...(isMeta ? { isMeta } : {}), message: { content } });
// Claude Code bir mesajın bloklarını ayrı kayıtlara yazar (önce düşünce, sonra metin; kimlik ortak).
const reply = (s: number, id: string, text: string, stop = "end_turn") =>
  line({
    type: "assistant",
    timestamp: at(s),
    message: { id, content: [{ type: "thinking", thinking: "…" }], stop_reason: stop },
  }) +
  line({
    type: "assistant",
    timestamp: at(s),
    message: { id, content: [{ type: "text", text: text }], stop_reason: stop },
  });
const turnEnd = (s: number) =>
  line({ type: "system", subtype: "turn_duration", timestamp: at(s), durationMs: 1000 });

const QUESTION =
  "Site değişiklikleri hâlâ commit'lenmedi.\n\nCommit'e de izin verirseniz bütün değişiklikleri `calisan1/acik-tema` dalına commit'lerim.";
const status = { open: true, approvalTime: null };

const dir = mkdtempSync(join(tmpdir(), "etkinlik-cevap-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("düz metinle soru: cevap bekliyor", () => {
  it("soruyla biten tur cevap gösterir; Ali yazınca çalışıyor, sonra yine boşta", () => {
    const path = join(dir, "oturum.jsonl");
    const queue = new JsonlQueue();
    writeFileSync(path, prompt(0, "işi yap") + reply(5, "m1", QUESTION) + turnEnd(5));
    const now = T0 + 60_000;
    const summary = queue.oku(path);
    expect(summary?.sonSoru).toEqual({ time: at(5), text: QUESTION });
    const action = memberAction(summary, status, now);
    // Toplantı sayfası soruyu terminale girmeden gösterir.
    expect(action).toEqual({
      kind: "cevap",
      time: at(5),
      pending: { kind: "soru", text: QUESTION },
    });
    // Kart ve farkındalık: çalışıyor sayılmaz.
    expect(PENDING.has(action!.kind)).toBe(true);

    appendFileSync(path, prompt(70, "evet, commit'le"));
    const fresh = queue.oku(path);
    expect(fresh?.sonSoru).toBeUndefined();
    expect(memberAction(fresh, status, T0 + 71_000)?.kind).toBe("dusunuyor");

    appendFileSync(path, reply(80, "m2", "Commit'lendi: 40fec29.") + turnEnd(80));
    expect(memberAction(queue.oku(path), status, T0 + 90_000)).toBeUndefined();
  });

  it("koordinatörden gelen ekip mesajı da soruyu temizler", () => {
    const lines = (
      prompt(0, "işi yap") +
      reply(5, "m1", QUESTION) +
      turnEnd(5) +
      prompt(
        30,
        '<cross-session-message from="uds:x" from-name="koordinator-robot-projesi">Ali onayladı, commit\'le.</cross-session-message>',
        true,
      )
    ).split("\n");
    expect(sessionSummary(lines).sonSoru).toBeUndefined();
  });

  it("kesinti (Esc) soruyu temizler", () => {
    const lines = (
      prompt(0, "işi yap") +
      reply(5, "m1", QUESTION) +
      prompt(9, "[Request interrupted by user]")
    ).split("\n");
    expect(sessionSummary(lines).sonSoru).toBeUndefined();
  });

  it("araç çağrısı metnindeki soru tur sonu sayılmaz; soru olmayan bitiş boşta", () => {
    const tools = (
      prompt(0, "işi yap") + reply(2, "m1", "Hangi dosya? Bakıyorum.", "tool_use")
    ).split("\n");
    expect(sessionSummary(tools).sonSoru).toBeUndefined();
    const done = (
      prompt(0, "işi yap") +
      reply(5, "m1", "Teslim bloğu koordinatöre gitti.") +
      turnEnd(5)
    ).split("\n");
    expect(memberAction(sessionSummary(done), status, T0 + 60_000)).toBeUndefined();
  });

  it("izin istemi açıksa onay önce gelir", () => {
    const summary = sessionSummary((prompt(0, "işi yap") + reply(5, "m1", QUESTION)).split("\n"));
    expect(memberAction(summary, { open: true, approvalTime: at(6) }, T0 + 60_000)?.kind).toBe(
      "onay",
    );
  });

  it("bekleyen AskUserQuestion da cevap bekler; saatlerce sürse de boşta düşmez", () => {
    const summary = sessionSummary(
      (
        prompt(0, "işi yap") +
        line({
          type: "assistant",
          timestamp: at(5),
          message: {
            id: "m1",
            content: [
              { type: "tool_use", id: "q1", name: "AskUserQuestion", input: { questions: [] } },
            ],
            stop_reason: "tool_use",
          },
        })
      ).split("\n"),
    );
    expect(memberAction(summary, status, T0 + 60_000)).toEqual({ kind: "cevap", time: at(5) });
    expect(memberAction(summary, status, T0 + 3 * 60 * 60_000)?.kind).toBe("cevap");
  });
});
