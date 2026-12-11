// Uçtan uca: oturum JSONL dosyası → JsonlKuyrugu → uyeEylemi. Yardımcı ajan ya da arka plan
// komutu sürerken tur bitse de üye "boşta" değil "bekliyor" görünür; bildirimler gelince boşa döner.
import { appendFileSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  BACKGROUND_STALE_MS,
  JsonlQueue,
  COMMAND_IDLE_MS,
  backgroundStart,
  finishedTasks,
  isCommandLive,
  memberAction,
} from "./activity";

const T0 = Date.parse("2026-10-18T12:00:00.000Z");
const at = (s: number) => new Date(T0 + s * 1000).toISOString();
const line = (o: object) => `${JSON.stringify(o)}\n`;

const assistant = (s: number, content: unknown[], stop: string | null) =>
  line({ type: "assistant", timestamp: at(s), message: { content, stop_reason: stop } });
const result = (s: number, id: string, text: string) =>
  line({
    type: "user",
    timestamp: at(s),
    message: {
      content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }],
    },
  });
const notification = (s: number, taskId: string, status = "completed") =>
  `<task-notification>\n<task-id>${taskId}</task-id>\n<status>${status}</status>\n<summary>x</summary>\n</task-notification>`;

const dir = mkdtempSync(join(tmpdir(), "etkinlik-bekliyor-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("arka plan işi: bekliyor durumu", () => {
  it("ajan + arka plan komutu sürerken bekliyor, bildirimlerle boşa döner", () => {
    const path = join(dir, "oturum.jsonl");
    const queue = new JsonlQueue();
    const status = { open: true, approvalTime: null };
    writeFileSync(
      path,
      line({ type: "user", timestamp: at(0), message: { content: "işi yap" } }) +
        assistant(
          1,
          [{ type: "tool_use", id: "t1", name: "Agent", input: { run_in_background: true } }],
          "tool_use",
        ) +
        result(
          2,
          "t1",
          "Async agent launched successfully. (internal)\nagentId: a5fb2ed0ab46a6910 (internal ID)",
        ) +
        assistant(
          3,
          [{ type: "tool_use", id: "t2", name: "Bash", input: { run_in_background: true } }],
          "tool_use",
        ) +
        result(
          4,
          "t2",
          "Command running in background with ID: b5l3syw4x. Output is being written to: x",
        ) +
        assistant(5, [{ type: "text", text: "Bekliyorum." }], "end_turn") +
        line({ type: "system", subtype: "turn_duration", timestamp: at(5) }),
    );
    // Tur bitti; eskiden burada "boşta" görünürdü. Komutun çıktısı akıyor sayılır.
    expect(memberAction(queue.oku(path), status, T0 + 60_000, () => true)).toEqual({
      kind: "bekliyor",
      detail: "1 subagent, 1 background job",
      time: at(2),
    });

    // Komut biter: bildirim kayda attachment olarak düşer.
    appendFileSync(
      path,
      line({
        type: "attachment",
        timestamp: at(30),
        attachment: {
          type: "queued_command",
          commandMode: "task-notification",
          prompt: notification(30, "b5l3syw4x"),
        },
      }),
    );
    expect(memberAction(queue.oku(path), status, T0 + 61_000, () => true)?.detail).toBe(
      "1 subagent",
    );

    // Ajan biter: bildirim kullanıcı mesajı olarak gelir, tur yeniden başlar ve biter.
    appendFileSync(
      path,
      line({
        type: "user",
        timestamp: at(40),
        message: { content: notification(40, "a5fb2ed0ab46a6910") },
      }) +
        assistant(41, [{ type: "text", text: "Bitti." }], "end_turn") +
        line({ type: "system", subtype: "turn_duration", timestamp: at(41) }),
    );
    expect(memberAction(queue.oku(path), status, T0 + 62_000)).toBeUndefined();
  });

  it("süren tur ve araç çağrısı bekliyordan önce gelir; çok eski iş bayat sayılır", () => {
    const path = join(dir, "oturum2.jsonl");
    const queue = new JsonlQueue();
    const status = { open: true, approvalTime: null };
    writeFileSync(
      path,
      assistant(1, [{ type: "tool_use", id: "t1", name: "Agent", input: {} }], "tool_use") +
        result(2, "t1", "Async agent launched successfully.\nagentId: aa11") +
        assistant(
          3,
          [{ type: "tool_use", id: "t3", name: "Read", input: { file_path: "C:/x/a.ts" } }],
          "tool_use",
        ),
    );
    expect(memberAction(queue.oku(path), status, T0 + 5_000)?.kind).toBe("okuyor");
    appendFileSync(
      path,
      result(4, "t3", "dosya") + assistant(5, [{ type: "text", text: "tamam" }], "end_turn"),
    );
    expect(memberAction(queue.oku(path), status, T0 + 6_000)?.kind).toBe("bekliyor");
    expect(
      memberAction(queue.oku(path), status, T0 + BACKGROUND_STALE_MS + 10_000),
    ).toBeUndefined();
    expect(
      memberAction(queue.oku(path), { open: false, approvalTime: null }, T0 + 6_000),
    ).toBeUndefined();
  });

  it("tur bitmiş, yalnız arka plan komutu kalmış (Luna, 2026-10-20): boşta", () => {
    // Deneme sunucusu arka planda başlatıldı, sonra dışarıdan kapandı; bitiş bildirimi hiç gelmedi.
    const path = join(dir, "oturum3.jsonl");
    const queue = new JsonlQueue();
    writeFileSync(
      path,
      line({ type: "user", timestamp: at(0), message: { content: "çalışmaları kapat" } }) +
        assistant(
          1,
          [
            {
              type: "tool_use",
              id: "t1",
              name: "Bash",
              input: { command: "npx next start -p 4211", run_in_background: true },
            },
          ],
          "tool_use",
        ) +
        result(
          2,
          "t1",
          "Command running in background with ID: bj0t08cjc. Output is being written to: x",
        ) +
        assistant(3, [{ type: "text", text: "Üçünü de kapattım." }], "end_turn") +
        line({ type: "system", subtype: "turn_duration", timestamp: at(3) }),
    );
    const summary = queue.oku(path);
    expect(summary?.arkaPlan.map((i) => i.id)).toEqual(["bj0t08cjc"]);
    expect(
      memberAction(summary, { open: true, approvalTime: null }, T0 + 30 * 60_000),
    ).toBeUndefined();
  });

  it("tur bitmiş, arka plan komutunun çıktısı akıyor (Mochi'nin test koşusu, 2026-10-20): bekliyor", () => {
    const output = join(dir, "b7test.output");
    writeFileSync(output, "RUN v3");
    const path = join(dir, "oturum4.jsonl");
    writeFileSync(
      path,
      assistant(
        1,
        [
          {
            type: "tool_use",
            id: "t1",
            name: "Bash",
            input: { command: "npm test", run_in_background: true },
          },
        ],
        "tool_use",
      ) +
        result(
          2,
          "t1",
          `Command running in background with ID: b7test. Output is being written to: ${output}`,
        ) +
        assistant(3, [{ type: "text", text: "Testler bitince teslim ederim." }], "end_turn") +
        line({ type: "system", subtype: "turn_duration", timestamp: at(3) }),
    );
    const summary = new JsonlQueue().oku(path);
    expect(summary?.arkaPlan[0]?.output).toBe(output);
    // Çıktı 30 sn önce yazıldı → canlı.
    const now = T0 + 60_000;
    utimesSync(output, (T0 + 30_000) / 1000, (T0 + 30_000) / 1000);
    expect(isCommandLive(summary!.arkaPlan[0]!, now)).toBe(true);
    expect(memberAction(summary, { open: true, approvalTime: null }, now)).toMatchObject({
      kind: "arkaplan",
      detail: "npm test",
    });

    // Çıktı KOMUT_DURGUN_MS'ten uzun süredir büyümüyor (süreç ölmüş ya da susmuş): boşta.
    const old = (now - COMMAND_IDLE_MS - 60_000) / 1000;
    utimesSync(output, old, old);
    expect(isCommandLive(summary!.arkaPlan[0]!, now)).toBe(false);
    expect(memberAction(summary, { open: true, approvalTime: null }, now)).toBeUndefined();

    // Çıktı dosyası hiç yoksa (silinmiş/okunamıyor) da boşta.
    expect(
      isCommandLive({ id: "x", kind: "komut", time: at(0), output: join(dir, "yok") }, now),
    ).toBe(false);
  });

  it("dosya/komut çıktısındaki örnek başlangıç metni iş sayılmaz (Pixel, 2026-10-20)", () => {
    // Gerçek kayıt: test dosyası `cat` ile okundu, sonucunda örnek agentId satırları vardı;
    // üye "2 subagents" bekliyor göründü.
    const path = join(dir, "oturum5.jsonl");
    writeFileSync(
      path,
      assistant(
        1,
        [
          {
            type: "tool_use",
            id: "t1",
            name: "Bash",
            input: { command: "cat etkinlik-bekliyor.test.ts" },
          },
        ],
        "tool_use",
      ) +
        result(
          2,
          "t1",
          [
            'sonuc(2, "t1", "Async agent launched successfully. (internal)',
            'agentId: a5fb2ed0ab46a6910 (internal ID)")',
            'sonuc(2, "t1", "Async agent launched successfully.',
            'agentId: aa11")',
          ].join("\n") +
            '"Command running in background with ID: bj0t08cjc. Output is being written to: x"',
        ) +
        assistant(
          3,
          [{ type: "tool_use", id: "t2", name: "Read", input: { file_path: "C:/x/notlar.md" } }],
          "tool_use",
        ) +
        result(4, "t2", "Async agent launched successfully.\nagentId: bb22") +
        assistant(5, [{ type: "text", text: "Bitti." }], "end_turn") +
        line({ type: "system", subtype: "turn_duration", timestamp: at(5) }),
    );
    const summary = new JsonlQueue().oku(path);
    expect(summary?.arkaPlan).toEqual([]);
    expect(
      memberAction(summary, { open: true, approvalTime: null }, T0 + 60_000, () => true),
    ).toBeUndefined();
  });

  it("başlangıç ve bitiş metinleri", () => {
    expect(backgroundStart("Command running in background with ID: bx9", at(0))).toEqual({
      id: "bx9",
      kind: "komut",
      time: at(0),
    });
    expect(
      backgroundStart(
        "Command running in background with ID: bl3j. Output is being written to: C:\\Users\\m\\tasks\\bl3j.output. You will be notified when it completes.",
        at(0),
      )?.output,
    ).toBe("C:\\Users\\m\\tasks\\bl3j.output");
    expect(backgroundStart("Read sonucu", at(0))).toBeNull();
    expect(
      finishedTasks(notification(0, "k1", "failed") + notification(0, "k2", "running")),
    ).toEqual(["k1"]);
  });
});

describe("pencereden büyük kayıt: düşünen üye boşta görünmez", () => {
  // 2026-10-22: Mochi'nin son kaydı 508 KB'lık tek araç sonucuydu (pencere 256 KB). Pencere satırın
  // ortasında başladı, satır yarım diye atıldı; tur izi kalmadı ve 5 dk düşünen üye "boşta" göründü.
  it("son araç sonucu pencereden büyükken uzun düşünmede tur sürüyor sayılır", () => {
    const path = join(dir, "buyuk-kayit.jsonl");
    writeFileSync(
      path,
      line({ type: "user", timestamp: at(0), message: { content: "işi yap" } }) +
        assistant(
          1,
          [{ type: "tool_use", id: "r1", name: "Read", input: { file_path: "C:/a.png" } }],
          "tool_use",
        ) +
        result(2, "r1", "x".repeat(4096)) +
        line({
          type: "attachment",
          timestamp: at(2),
          attachment: { type: "total_tokens_reminder" },
        }),
    );
    const queue = new JsonlQueue(1024);
    const summary = queue.oku(path);
    expect(summary?.kind?.son).toBe(at(2));
    // Model 5 dk sessizce düşünüyor (kayda bir şey yazılmıyor).
    const action = memberAction(
      summary,
      { open: true, approvalTime: null },
      T0 + 5 * 60_000,
      () => false,
    );
    expect(action?.kind).toBe("dusunuyor");
  });
});

describe("yalnız arka plan komutu: yardımcı sayılmaz (Bolt, 2026-10-23)", () => {
  // Gerçek kayıt (calisan5): render `nazik calistir` ile run_in_background başlatıldı, tur bitti;
  // kart "Yardımcıları bekliyor" diyordu, ortada alt ajan yoktu.
  const record =
    line({ type: "user", timestamp: at(0), message: { content: "render al" } }) +
    assistant(
      1,
      [
        {
          type: "tool_use",
          id: "toolu_01",
          name: "Bash",
          input: {
            command:
              "cd /c/Workspace/.calisma/calisan5/video-deposu/blender/icini-gor/kalem; nazik calistir -- cad calistir cekimler.py -- C:/Workspace/veri/gecici/icini-gor-kalem",
            description: "Tam çözünürlük çekim render'ını başlat",
            run_in_background: true,
          },
        },
      ],
      "tool_use",
    ) +
    result(
      2,
      "toolu_01",
      "Command running in background with ID: byvwtf93p. Output is being written to: C:\\Users\\user\\AppData\\Local\\Temp\\claude\\C--workspace\\edb0937a\\tasks\\byvwtf93p.output. You will be notified when it completes.",
    ) +
    assistant(3, [{ type: "text", text: "Render arka planda başladı." }], "end_turn") +
    line({ type: "system", subtype: "turn_duration", timestamp: at(3) });

  it("arkaplan eylemi, ayrıntıda komutun açıklaması", () => {
    const path = join(dir, "bolt.jsonl");
    writeFileSync(path, record);
    const summary = new JsonlQueue().oku(path);
    expect(summary?.arkaPlan[0]?.name).toBe("Tam çözünürlük çekim render'ını başlat");
    expect(
      memberAction(summary, { open: true, approvalTime: null }, T0 + 60_000, () => true),
    ).toEqual({
      kind: "arkaplan",
      detail: "Tam çözünürlük çekim render'ını başlat",
      time: at(2),
    });
    // Kanca sıfır yardımcı dese de aynı: yardımcı yok.
    expect(
      memberAction(
        summary,
        { open: true, approvalTime: null, helpers: 0 },
        T0 + 60_000,
        () => true,
      ),
    ).toMatchObject({ kind: "arkaplan" });
  });

  it("gerçek alt ajan da sürüyorsa yardımcı bekleniyor kalır", () => {
    const path = join(dir, "bolt-ajan.jsonl");
    writeFileSync(path, record);
    const summary = new JsonlQueue().oku(path);
    expect(
      memberAction(
        summary,
        { open: true, approvalTime: null, helpers: 1 },
        T0 + 60_000,
        () => true,
      ),
    ).toMatchObject({ kind: "bekliyor", detail: "1 subagent, 1 background job" });
  });

  it("çıktı yazmayan nazik render'ı: sıra girişi ve süreci yaşadıkça sürer, bitince düşer", () => {
    const path = join(dir, "bolt-nazik.jsonl");
    writeFileSync(path, record);
    const task = new JsonlQueue().oku(path)!.arkaPlan[0]!;
    expect(task.nazik).toContain("nazik calistir -- cad calistir cekimler.py");
    // Gerçek sıra girişi biçimi (C:\Workspace\veri\nazik-sira\<ms>-<pid>.json).
    const entry = {
      pid: 12392,
      cmd: "cad calistir cekimler.py -- C:/Workspace/veri/gecici/icini-gor-kalem",
      sirayaGiris: at(2),
    };
    const later = T0 + 40 * 60_000; // çıktı dosyası yok ve KOMUT_DURGUN_MS çoktan geçti
    const live = (order: (typeof entry)[], alive = true) =>
      isCommandLive(
        task,
        later,
        () => order,
        () => alive,
      );
    expect(live([entry])).toBe(true);
    // Render bitti: nazik girişini siler.
    expect(live([])).toBe(false);
    // Süreç ölmüş (giriş kalmış): boşta.
    expect(live([entry], false)).toBe(false);
    // Başka komutun ya da çok sonra başlamış aynı komutun girişi bu işe ait değil.
    expect(live([{ ...entry, cmd: "blender -b sahne.blend" }])).toBe(false);
    expect(live([{ ...entry, sirayaGiris: at(600) }])).toBe(false);
    const summary = new JsonlQueue().oku(path);
    expect(
      memberAction(summary, { open: true, approvalTime: null }, later, (i, n) =>
        isCommandLive(
          i,
          n,
          () => [entry],
          () => true,
        ),
      ),
    ).toMatchObject({ kind: "arkaplan", detail: "Tam çözünürlük çekim render'ını başlat" });
  });
});
