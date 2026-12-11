// Kart, tur bitip arka plan komutu beklenirken "boşta"ya düşüyordu (2026-11-27, Ali: "terminal iş
// yapmasına rağmen kart boş"). Komutlar gerçek kayıtlardan: çıktı `> log 2>&1` ile dosyaya gidince
// Claude Code'un görev çıktı dosyası boş kalır, KOMUT_DURGUN_MS sonra iş ölmüş sanılıyordu.
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  JsonlQueue,
  COMMAND_IDLE_MS,
  isCommandLive,
  memberAction,
  redirectTargets,
} from "./activity";

const dir = mkdtempSync(join(tmpdir(), "etkinlik-yonlendirme-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const min = 60_000;
const adjust = (path: string, ms: number) => utimesSync(path, ms / 1000, ms / 1000);

/** Gerçek kayıt biçimi: arka plan komutu başlar, tur biter (turn_duration). */
function record(head: number, command: string, description: string, output: string): string {
  const z = (ms: number) => new Date(head + ms).toISOString();
  const s = (o: object) => `${JSON.stringify(o)}\n`;
  return (
    s({ type: "user", timestamp: z(-5_000), message: { content: "işi yap" } }) +
    s({
      type: "assistant",
      timestamp: z(0),
      message: {
        stop_reason: "tool_use",
        content: [
          {
            type: "tool_use",
            id: "t1",
            name: "Bash",
            input: { command: command, description: description, run_in_background: true },
          },
        ],
      },
    }) +
    s({
      type: "user",
      timestamp: z(500),
      message: {
        content: [
          {
            type: "tool_result",
            tool_use_id: "t1",
            content: `Command running in background with ID: bx1. Output is being written to: ${output}. You will be notified when it completes — do not poll that file or sleep while waiting.`,
          },
        ],
      },
    }) +
    s({
      type: "assistant",
      timestamp: z(2_000),
      message: { stop_reason: "end_turn", content: [{ type: "text", text: "Bitince bakarım." }] },
    }) +
    s({ type: "system", subtype: "turn_duration", timestamp: z(2_100) })
  );
}

describe("yönlendirme hedefleri (gerçek komutlar)", () => {
  it("mutlak yol, göreli yol + cd, değişken, ekleme ve 2>&1", () => {
    // calisan, 21.11 koli toplu üretimi (49 dk)
    expect(
      redirectTargets(
        "bash /c/Workspace/veri/gecici/magaza-projesi/koli/toplu.sh > /c/Workspace/veri/gecici/magaza-projesi/koli/toplu.log 2>&1",
      ),
    ).toEqual(["C:/Workspace/veri/gecici/magaza-projesi/koli/toplu.log"]);
    // 20.11 desenli ürün görselleri (57 dk): göreli log, cd ile
    expect(
      redirectTargets(
        "cd /c/Workspace/veri/gecici/magaza-projesi/gorseller && bash render/duz.sh > render/duz.log 2>&1",
      ),
    ).toEqual(["C:/Workspace/veri/gecici/magaza-projesi/gorseller/render/duz.log"]);
    // 25.11 calisma teslim
    expect(
      redirectTargets(
        'calisma teslim > C:/Workspace/veri/gecici/kart-dugme-duzeltme/teslim.log 2>&1; echo "çıkış $?" >> C:/Workspace/veri/gecici/kart-dugme-duzeltme/teslim.log',
      ),
    ).toEqual(["C:/Workspace/veri/gecici/kart-dugme-duzeltme/teslim.log"]);
    // Mochi, 27.11 nazik zinciri
    expect(
      redirectTargets(
        '(nazik calistir -- npm run typecheck > /c/Workspace/veri/gecici/kart-3b-boyut/typecheck2.log 2>&1; echo "tc exit $?" >> /c/Workspace/veri/gecici/kart-3b-boyut/typecheck2.log; nazik calistir -- npm test > /c/Workspace/veri/gecici/kart-3b-boyut/test2.log 2>&1; echo "test exit $?" >> /c/Workspace/veri/gecici/kart-3b-boyut/test2.log)',
      ),
    ).toEqual([
      "C:/Workspace/veri/gecici/kart-3b-boyut/typecheck2.log",
      "C:/Workspace/veri/gecici/kart-3b-boyut/test2.log",
    ]);
    // Değişkenli yol ve tee
    expect(
      redirectTargets(
        "D=C:/Workspace/veri/gecici/x && node a.js 2>&1 | tee -a $D/a.log; node b.js >${D}/b.log",
      ),
    ).toEqual(["C:/Workspace/veri/gecici/x/a.log", "C:/Workspace/veri/gecici/x/b.log"]);
  });

  it("hedef olmayanlar: /dev/null, çözülemeyen göreli yol, tırnak içindeki >", () => {
    expect(redirectTargets("npm test > /dev/null 2>&1")).toEqual([]);
    expect(redirectTargets("sh tam-kos.sh > tam-kos.log 2>&1")).toEqual([]);
    expect(redirectTargets("sed -i 's#a > b#c#' x.txt")).toEqual([]);
    expect(redirectTargets("npm test")).toEqual([]);
  });
});

describe("çıktısı log dosyasına giden arka plan komutu", () => {
  it("render serisi (a77e1a0b, 20.11): log yazıldıkça arkaplan, eskiden boşa düşüyordu", () => {
    const head = Date.parse("2026-11-20T17:56:46.378Z");
    const folder = join(dir, "kapak-mockup");
    mkdirSync(folder, { recursive: true });
    const output = join(dir, "b7bm81blt.output");
    const log = join(folder, "tam-kos.log");
    writeFileSync(output, ""); // Claude Code'un görev dosyası: komut yönlendirdiği için boş
    writeFileSync(log, "nazik: sınırlandı\n00:03.438  cycles\n");
    const path = join(dir, "a77e1a0b.jsonl");
    writeFileSync(
      path,
      record(
        head,
        `cd ${folder.replace(/\\/g, "/")} && sh tam-kos.sh > tam-kos.log 2>&1`,
        "Tam çözünürlük render serisini çalıştır",
        output,
      ),
    );
    const summary = new JsonlQueue().oku(path);
    const now = head + 12 * min; // canlı kayıtta kart 18:01:46'dan bitişe (18:21) dek boştaydı
    adjust(output, head + 1_000);
    adjust(log, now - 20_000); // blender çıktısı akıyor
    expect(memberAction(summary, { open: true, approvalTime: null }, now)).toMatchObject({
      kind: "arkaplan",
      detail: "Tam çözünürlük render serisini çalıştır",
    });
    // Log da durmuşsa (süreç ölmüş, bildirim gelmemiş): boşta.
    adjust(log, now - COMMAND_IDLE_MS - min);
    expect(memberAction(summary, { open: true, approvalTime: null }, now)).toBeUndefined();
  });

  it("koli toplu üretimi (18c48699, 21.11): mutlak log yolu", () => {
    const head = Date.parse("2026-11-21T11:08:02.489Z");
    const output = join(dir, "b12bio3p0.output");
    const log = join(dir, "toplu.log");
    writeFileSync(output, "");
    writeFileSync(log, "kare 12/31\n");
    const path = join(dir, "18c48699.jsonl");
    writeFileSync(
      path,
      record(
        head,
        `bash /c/x/koli/toplu.sh > ${log.replace(/\\/g, "/")} 2>&1`,
        "31 koli karesinin toplu üretimini başlat",
        output,
      ),
    );
    const summary = new JsonlQueue().oku(path);
    const now = head + 30 * min; // canlı kayıtta 11:13'ten 11:57'ye dek boştaydı
    adjust(output, head + 1_000);
    adjust(log, now - 90_000);
    expect(summary?.arkaPlan[0]?.targets).toEqual([log.replace(/\\/g, "/")]);
    expect(memberAction(summary, { open: true, approvalTime: null }, now)).toMatchObject({
      kind: "arkaplan",
      detail: "31 koli karesinin toplu üretimini başlat",
    });
  });

  it("deneme sunucusu susmuşsa boşta kalır; işten önce yazılmış eski log sayılmaz", () => {
    const head = Date.parse("2026-11-22T16:43:40.512Z");
    const output = join(dir, "bxv8e4a1m.output");
    const log = join(dir, "dev.log");
    writeFileSync(output, "");
    writeFileSync(log, "ready on 3271\n");
    const path = join(dir, "0b1e4fb2.jsonl");
    writeFileSync(
      path,
      record(
        head,
        `npx next dev -p 3271 > ${log.replace(/\\/g, "/")} 2>&1`,
        "Deneme sunucusu",
        output,
      ),
    );
    const summary = new JsonlQueue().oku(path);
    const task = summary!.arkaPlan[0]!;
    adjust(output, head + 1_000);
    adjust(log, head + 10_000); // açılışta bir kez yazdı, sonra sustu
    expect(
      memberAction(summary, { open: true, approvalTime: null }, head + 12 * min),
    ).toBeUndefined();
    // Başka bir işin kalıntısı: log, bu iş başlamadan çok önce yazılmış.
    adjust(log, head - 10 * min);
    expect(isCommandLive(task, head + 6 * min, () => [])).toBe(false);
  });
});

describe("nazik zinciri", () => {
  it("ikinci nazik komutu sıraya geç girer (Mochi, 27.11 15:58): yine bu işin", () => {
    const head = Date.parse("2026-11-27T15:53:54.226Z");
    const output = join(dir, "bw8ztidio.output");
    writeFileSync(output, "");
    adjust(output, head + 1_000);
    const path = join(dir, "a02e229e.jsonl");
    writeFileSync(
      path,
      record(
        head,
        '(nazik calistir -- npm run typecheck > /c/yok/typecheck2.log 2>&1; echo "tc exit $?" >> /c/yok/typecheck2.log; nazik calistir -- npm test > /c/yok/test2.log 2>&1; echo "test exit $?" >> /c/yok/test2.log)',
        "Main üzerine kurulan dalda typecheck ve tam testi yeniden çalıştır",
        output,
      ),
    );
    const task = new JsonlQueue().oku(path)!.arkaPlan[0]!;
    // npm test sıraya typecheck bitince girdi (16:02:41'de bitti, 246 sn sürdü).
    const test = { pid: 4242, cmd: "npm test", sirayaGiris: "2026-11-27T15:58:34.000Z" };
    const now = Date.parse("2026-11-27T16:00:30.000Z");
    expect(
      isCommandLive(
        task,
        now,
        () => [test],
        () => true,
      ),
    ).toBe(true);
    // İşten önce sıraya girmiş aynı komut bu işin değil.
    expect(
      isCommandLive(
        task,
        now,
        () => [{ ...test, sirayaGiris: "2026-11-27T15:40:00.000Z" }],
        () => true,
      ),
    ).toBe(false);
  });
});
