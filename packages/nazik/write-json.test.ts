import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Worker } from "node:worker_threads";
import { describe, expect, it } from "vitest";
// @ts-expect-error — düz JS modülü (tip bildirimi yok)
import { LOCK_STALE_MS, updateEntry, enqueue, waitForSlot, waitForSlotSync } from "./queue.mjs";
// @ts-expect-error — düz JS modülü (tip bildirimi yok)
import { openFocus, readFocus } from "./focus.mjs";
// @ts-expect-error — düz JS modülü (tip bildirimi yok)
import { WRITE_RETRY_DELAYS_MS, writeAtomic } from "./write-json.mjs";

const folder = () => mkdtempSync(join(tmpdir(), "nazik-yaz-"));
const read = (f: string) => JSON.parse(readFileSync(f, "utf8"));
const tmpler = (f: string) => readdirSync(dirname(f)).filter((n) => n.endsWith(".tmp"));

/** İlk `kez` çağrıda verilen kodla düşen, sonra gerçekten adlandıran sahte renameSync. */
function dropped(code: string, times: number) {
  let n = 0;
  const waiting: number[] = [];
  return {
    call: () => n,
    waiting,
    option: {
      rename: (a: string, b: string) => {
        if (n++ < times) throw Object.assign(new Error(code), { code });
        renameSync(a, b);
      },
      wait: (ms: number) => void waiting.push(ms),
    },
  };
}

describe("atomikYaz (geçici dosya + yeniden adlandırma)", () => {
  it.each(["EPERM", "EACCES", "EBUSY"])(
    "geçici kilitte (%s) artan beklemeyle yeniden dener ve başarır",
    (code) => {
      const f = join(folder(), "a.json");
      const d = dropped(code, 3);
      writeAtomic(f, { x: 1 }, d.option);
      expect(read(f)).toEqual({ x: 1 });
      expect(d.call()).toBe(4);
      expect(d.waiting).toEqual(WRITE_RETRY_DELAYS_MS.slice(0, 3));
      expect(tmpler(f)).toEqual([]);
    },
  );

  it("kalıcı kilitte sınırlı denemeden sonra fırlatır; eski içerik durur, .tmp kalmaz", () => {
    const f = join(folder(), "a.json");
    writeAtomic(f, { old: true });
    const d = dropped("EPERM", Infinity);
    expect(() => writeAtomic(f, { fresh: true }, d.option)).toThrow("EPERM");
    expect(d.call()).toBe(WRITE_RETRY_DELAYS_MS.length + 1);
    expect(d.waiting).toEqual(WRITE_RETRY_DELAYS_MS);
    expect(read(f)).toEqual({ old: true });
    expect(tmpler(f)).toEqual([]);
  });

  it.each(["ENOSPC", "ENOENT", "EXDEV"])(
    "başka hatada (%s) yeniden denemez, beklemez; .tmp kalmaz",
    (code) => {
      const f = join(folder(), "a.json");
      const d = dropped(code, Infinity);
      expect(() => writeAtomic(f, {}, d.option)).toThrow(code);
      expect(d.call()).toBe(1);
      expect(d.waiting).toEqual([]);
      expect(tmpler(f)).toEqual([]);
    },
  );

  it("toplam bekleme sıra kilidinin eskime süresinin onda birini geçmez", () => {
    const total = WRITE_RETRY_DELAYS_MS.reduce((a: number, b: number) => a + b, 0);
    expect(total).toBeLessThan(LOCK_STALE_MS / 10);
  });
});

/** Dosyayı ayrı iş parçacığında `ms` boyunca açık tutar (yazan taraf eşzamanlı beklerken kapansın). */
async function keepOpen(f: string, ms: number) {
  const w = new Worker(
    `const { openSync, closeSync } = require("node:fs");
     const { parentPort, workerData: d } = require("node:worker_threads");
     const fd = openSync(d.f, "r");
     parentPort.postMessage("acik");
     Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, d.ms);
     closeSync(fd);`,
    { eval: true, workerData: { f, ms } },
  );
  const closed = new Promise((r) => w.once("exit", r));
  await new Promise((r) => w.once("message", r));
  return { closed };
}

// Gerçek Windows davranışı: okuyan açık tutarken yeniden adlandırma EPERM verir.
describe.runIf(process.platform === "win32")("okuyan süreç dosyayı açık tutarken", () => {
  const say = () => undefined;
  const focus = () => false;

  it("başlama damgası, giriş güncelleme ve odak kaydı okuma bitince yazılır", async () => {
    const dir = folder();
    const f = enqueue({ pid: process.pid, cmd: "calisma teslim" }, dir);
    let t = await keepOpen(f, 200);
    expect(waitForSlotSync(f, { isAlive: () => true, say, dir, odak: focus })).toBe(true);
    await t.closed;
    expect(read(f).basladi).toBeTruthy();

    t = await keepOpen(f, 200);
    expect(updateEntry(f, { askiyaHata: "x" })).toBe(true);
    await t.closed;
    expect(read(f).askiyaHata).toBe("x");

    const o = join(folder(), "odak.json");
    openFocus(10, { path: o });
    t = await keepOpen(o, 200);
    openFocus(20, { path: o });
    await t.closed;
    expect(readFocus(o).kalanMs).toBeGreaterThan(15 * 60_000);
    expect([...tmpler(f), ...tmpler(o)]).toEqual([]);
  });

  it("hiç kapanmazsa fırlatır; sıra kilidi bırakılır, giriş bozulmaz, .tmp kalmaz", async () => {
    const dir = folder();
    const f = enqueue({ pid: process.pid, cmd: "is" }, dir);
    const fd = openSync(f, "r");
    try {
      const o = { say, dir, odak: focus };
      expect(() => waitForSlotSync(f, { ...o, isAlive: () => true })).toThrow(/EPERM|EACCES|EBUSY/);
      expect(existsSync(join(dir, ".kilit"))).toBe(false);
      await expect(waitForSlot(f, { ...o, isAlive: async () => true })).rejects.toThrow(
        /EPERM|EACCES|EBUSY/,
      );
      expect(existsSync(join(dir, ".kilit"))).toBe(false);
      expect(tmpler(f)).toEqual([]);
      expect(read(f).basladi).toBeUndefined();
    } finally {
      closeSync(fd);
    }
  });
});
