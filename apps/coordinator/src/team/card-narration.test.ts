// Kartın son çıktı alanı: çalışanın kendi anlatımı. Örnek, Ali'nin ekran görüntüsündeki
// calisan6 terminalinin (yuklemeler/2026-10/f3e45982-image.png) JSONL karşılığıdır: terminalde
// "●" ile görünen yazı/düşünce blokları, "Ran N shell commands" olan araç çağrıları, yeşil "●"lu
// "Background command … completed" bildirimi ve son satırdaki `└ $ calisma teslim` komutu.
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { STEP_WINDOW_MS, JsonlQueue, narrationText, memberSteps } from "./activity";

const T0 = Date.parse("2026-10-29T19:22:00.000Z");
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const line = (o: object) => `${JSON.stringify(o)}\n`;
let no = 0;
const assistant = (s: number, content: object[], stop = "tool_use") =>
  line({
    type: "assistant",
    isSidechain: false,
    timestamp: at(s),
    uuid: `u${++no}`,
    message: { id: `msg_${no}`, model: "claude-opus-5-5", content, stop_reason: stop },
  });
const text = (s: number, text: string) => assistant(s, [{ type: "text", text }]);
const thought = (s: number, thinking: string) =>
  assistant(s, [{ type: "thinking", thinking, signature: "x" }]);
/** "Ran N shell commands": N PowerShell çağrısı ve sonuçları. */
const commands = (s: number, n: number) =>
  Array.from({ length: n }, (_, i) => {
    const id = `t${s}-${i}`;
    return (
      assistant(s, [{ type: "tool_use", id, name: "PowerShell", input: { command: "npm test" } }]) +
      line({
        type: "user",
        timestamp: at(s),
        uuid: `r${id}`,
        message: { content: [{ type: "tool_result", tool_use_id: id, content: "tamam" }] },
      })
    );
  }).join("");
const notification = (s: number) =>
  line({
    type: "attachment",
    timestamp: at(s),
    attachment: {
      type: "queued_command",
      commandMode: "task-notification",
      prompt:
        "<task-notification>\n<task-id>ornek1</task-id>\n<status>completed</status>\n" +
        '<summary>Background command "66f36e5 deneme yığınını 6,5 dk çalıştır" completed (exit code 0)</summary>\n</task-notification>',
    },
  });

const dir = mkdtempSync(join(tmpdir(), "kart-anlatim-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const SCREEN =
  commands(0, 2) +
  text(10, "Testler 19/19 geçti, tip kontrolü temiz. Deneme yığınının raporuna bakıyorum.") +
  commands(20, 3) +
  text(
    40,
    "Okuyucuda argüman sırası hatam vardı (`argv[1]` betiğin kendisi). Düzeltip kalp atışını doğrudan okuyorum.",
  ) +
  commands(50, 2) +
  thought(
    60,
    "66f36e5 kodu deneme yığını 6 dk 19 sn ayakta kaldı; `coordinator_started_at` 22:22:45, kalp atışı 22:29:04'te taze ve 4261'i baştan sona aynı PID (36380) dinledi. Betik bitince başlattığım terminal sunucusunu da kapatacağım.",
  ) +
  commands(70, 1) +
  notification(80) +
  commands(90, 2) +
  text(
    100,
    "It's from my worktree and started at 22:22:50 with my trial; I'm shutting down only this tree.",
  ) +
  commands(110, 3) +
  text(
    120,
    "Deneme koordinatörünün günlüğünde hata yok. Değişiklikleri commitleyip teslim ediyorum.",
  ) +
  assistant(130, [
    {
      type: "tool_use",
      id: "teslim",
      name: "PowerShell",
      input: {
        command: "cd C:\\Workspace\\.calisma\\calisan6\\sistem; calisma teslim *> teslim3.log",
        description: "Dalı teslim et",
      },
    },
  ]);

/** Kartın görünür yuvaları: arayüz son 3 satırı gösterir (bir öncesi üstte solarak çıkar). */
const visible = (a: { text: string }[]) => a.slice(-3).map((x) => x.text);

describe("kartta çalışanın anlatımı", () => {
  it("ekran görüntüsündeki terminal → yalnız son 3 anlatım cümlesi, en yenisi altta", () => {
    const path = join(dir, "ekran.jsonl");
    writeFileSync(path, SCREEN);
    const lines = memberSteps(new JsonlQueue().oku(path), true, T0 + 135_000);
    expect(visible(lines)).toEqual([
      "66f36e5 kodu deneme yığını 6 dk 19 sn ayakta kaldı; coordinator_started_at 22:22:45, kalp atışı 22:29:04'te taze ve 4261'i baştan sona aynı PID (36380) dinledi. Betik bitince başlattığım terminal sunucusunu da kapatacağım.",
      "It's from my worktree and started at 22:22:50 with my trial; I'm shutting down only this tree.",
      "Deneme koordinatörünün günlüğünde hata yok. Değişiklikleri commitleyip teslim ediyorum.",
    ]);
    // Araç/komut satırı, arayüz parçası, "●" işareti yok; araç görünümü (Araç(argüman)) yok.
    for (const s of lines) {
      expect(s.text).not.toMatch(/Ran \d|Background command|calisma teslim|\$ |●/);
      expect(s.tool).toBeUndefined();
    }
    // Tur sürüyor: en yeni satır canlı (arayüz ayrıca "Düşünüyor…" satırı eklemez), öncekiler bitti.
    expect(lines.map((s) => s.done)).toEqual([true, true, true, false]);
  });

  it("satırlar değişmedikçe aynı veri (yayın tetiklenmez); yeni anlatımda kayar", () => {
    const path = join(dir, "kayma.jsonl");
    writeFileSync(path, SCREEN);
    const queue = new JsonlQueue();
    const before = JSON.stringify(memberSteps(queue.oku(path), true, T0 + 135_000));
    appendFileSync(path, commands(140, 2));
    expect(JSON.stringify(memberSteps(queue.oku(path), true, T0 + 145_000))).toBe(before);
    appendFileSync(path, text(150, "Teslim sonucunu bekliyorum."));
    const later = memberSteps(queue.oku(path), true, T0 + 155_000);
    expect(visible(later).at(-1)).toBe("Teslim sonucunu bekliyorum.");
    expect(visible(later)[0]).toMatch(/^It's from my worktree/);
  });

  it("tur bitince son satır da bitti sayılır", () => {
    const path = join(dir, "bitti.jsonl");
    writeFileSync(
      path,
      SCREEN + assistant(140, [{ type: "text", text: "Teslim edildi." }], "end_turn"),
    );
    const lines = memberSteps(new JsonlQueue().oku(path), true, T0 + 145_000);
    expect(lines.at(-1)).toMatchObject({ text: "Teslim edildi.", done: true });
  });

  it("anlatım yoksa (yeni oturum) bugünkü araç adımları; pencere dışı anlatım sayılmaz", () => {
    const path = join(dir, "yeni.jsonl");
    writeFileSync(
      path,
      line({ type: "user", timestamp: at(0), message: { content: "Yeni iş: kartı düzelt" } }) +
        commands(1, 1),
    );
    const queue = new JsonlQueue();
    const fresh = memberSteps(queue.oku(path), true, T0 + 2_000);
    expect(fresh[0]?.text).toBe("Started working");
    expect(fresh.at(-1)?.tool).toBe("PowerShell");

    const old = join(dir, "eski.jsonl");
    writeFileSync(old, SCREEN);
    expect(memberSteps(queue.oku(old), true, T0 + STEP_WINDOW_MS + 200_000)).toEqual([]);
  });

  it("API hatası, modelsiz kayıt ve hazır cevap anlatım değildir", () => {
    const path = join(dir, "hata.jsonl");
    writeFileSync(
      path,
      text(0, "Başlıyorum.") +
        line({
          type: "assistant",
          isApiErrorMessage: true,
          timestamp: at(1),
          message: { model: "<synthetic>", content: [{ type: "text", text: "API Error: 529" }] },
        }) +
        text(2, "No response requested."),
    );
    expect(memberSteps(new JsonlQueue().oku(path), true, T0 + 3_000).map((a) => a.text)).toEqual([
      "Başlıyorum.",
    ]);
  });
});

describe("anlatimMetni", () => {
  it("markdown ve satır sonları tek satıra iner, ● ve kod bloğu atılır", () => {
    expect(
      narrationText("● **Bitti:** kart düzeldi.\n\n- `npm test` → 42/42\n```ts\nconst a = 1;\n```"),
    ).toBe("Bitti: kart düzeldi. npm test → 42/42");
    expect(narrationText("   \n ")).toBe("");
    expect(narrationText("a".repeat(500)).length).toBeLessThanOrEqual(240);
  });
});
