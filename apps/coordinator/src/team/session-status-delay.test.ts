// Uçtan uca: iş değişiminde oturumu sıfırlanan üye, yeni mesaj teslim edildiği an "çalışıyor"
// görünür ve adımları akar. 2026-10-19: yeni oturumun kayıt dosyası ilk mesajla yazıldığı için
// sıfırlamadan hemen sonraki yoklama dosyayı bulamıyor, 60 sn yeniden aramıyordu; Byte ~1 dk boşta göründü.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { createLogger } from "../logger";
import { SESSION_SCAN_MS, SessionFileFinder } from "./activity";
import { TeamTerminals } from "./terminals";

const windows = process.platform === "win32";
const testProcessDir = join(import.meta.dirname, "test-process");

async function wait<T>(fn: () => T | undefined | null | false, ms = 10_000): Promise<T> {
  const last = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > last) throw new Error("zaman aşımı");
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe("oturum dosyası bulucu", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-bulucu-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("sonradan yazılan dosyayı bir sonraki yoklamada bulur; tam tarama dakikada bir", () => {
    const root = "C:/w";
    const folder = join(tmp, "C--w");
    mkdirSync(folder, { recursive: true });
    const b = new SessionFileFinder(root, tmp);
    const t0 = 1_000_000;
    expect(b.yol("s1", t0)).toBeNull();
    writeFileSync(join(folder, "s1.jsonl"), "{}\n");
    expect(b.yol("s1", t0 + 750)).toBe(join(folder, "s1.jsonl"));

    // Başka klasördeki dosya (cwd farklı) yalnız tam taramayla bulunur.
    mkdirSync(join(tmp, "baska"), { recursive: true });
    expect(b.yol("s2", t0 + 1000)).toBeNull();
    writeFileSync(join(tmp, "baska", "s2.jsonl"), "{}\n");
    expect(b.yol("s2", t0 + 2000)).toBeNull();
    expect(b.yol("s2", t0 + 1000 + SESSION_SCAN_MS)).toBe(join(tmp, "baska", "s2.jsonl"));
  });
});

describe.skipIf(!windows)("sıfırlanan oturumun durumu (uçtan uca)", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-durum-gecikme-"));
  const projects = join(tmp, "projects");
  const old = { ...process.env };
  afterAll(async () => {
    process.env = old;
    // Kapatılan sahte süreçler klasörü bir an tutabilir.
    await new Promise((r) => setTimeout(r, 500));
    try {
      rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // geçici klasör; sistem temizler
    }
  });

  it("mesaj teslim edildiği an çalışıyor görünür, adımlar akar", async () => {
    process.env.WORKSPACE_CLAUDE_EXE = process.execPath;
    process.env.WORKSPACE_CLAUDE_PRE_ARGS = JSON.stringify([join(testProcessDir, "fake-claude.mjs")]);
    process.env.FAKE_CLAUDE_PROJECTS = projects;
    const root = join(tmp, "kok");
    mkdirSync(root, { recursive: true });
    const log = createLogger(join(tmp, "logs"), "t.log");
    const team = new TeamTerminals(root, join(tmp, "veri"), log, projects);
    const member = () => team.snapshot().find((u) => u.id === "calisan2")!;
    try {
      const t = team.get("calisan2")!;
      t.start(true);
      await wait(() => member().open);
      // İş değişimi: oturum sıfırlanır; sunucu yeni oturumu hemen yoklar (dosya henüz yok).
      t.restart("is_degisimi");
      await wait(() => member().open);
      expect(member().busy).toBe(false);
      const t0 = Date.now();
      expect(team.submit("calisan2", "[workspace] Yeni iş: durumu düzelt")).toBe(true);
      const worker = await wait(() => (member().busy ? member() : null), 5000);
      expect(Date.now() - t0).toBeLessThan(5000);
      expect(worker.action?.kind).toBe("arama");
      expect(worker.steps?.map((a) => a.text)).toEqual([
        "Started working",
        "Searching the code",
      ]);
    } finally {
      team.stopAll();
    }
  }, 30_000);
});
