// Açılış hatası (2026-12-04): istem dosyası okunamayınca (ENOENT) terminal sessizce kapalı kalıyordu.
// Hata yakalanır, durumda `acilisHatasi` olarak koordinatöre gider ve aralıkla yeniden denenir.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { Logger } from "../logger";
import { TeamTerminals } from "./terminals";

const silent = { info() {}, warn() {}, error() {}, debug() {} } as unknown as Logger;

describe("terminal açılış hatası", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-acilis-hatasi-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("hata fırlatmaz; kapalı kalır, durumda bildirilir ve yeniden denenir", async () => {
    const team = new TeamTerminals(tmp, join(tmp, "veri"), silent, join(tmp, "projeler"));
    team.startRetryMs = 50;
    const write = vi.spyOn(team, "writeRoleFiles").mockImplementation(() => {
      throw new Error(
        "ENOENT: no such file, open 'C:\\workspace\\sistem\\packages\\prompts\\ekip\\ortak.md'",
      );
    });
    const t = team.get("calisan1")!;
    try {
      expect(() => t.start(true)).not.toThrow();
      expect(t.open).toBe(false);
      const first = team.snapshot().find((u) => u.id === "calisan1")!;
      expect(first.open).toBe(false);
      expect(first.acilisHatasi?.mesaj).toContain("ortak.md");
      // Yeniden deneme; hata sürdükçe ilk an korunur (koordinatör tekrar bildirmez).
      const until = Date.now() + 5000;
      while (write.mock.calls.length < 3 && Date.now() < until)
        await new Promise((r) => setTimeout(r, 20));
      expect(write.mock.calls.length).toBeGreaterThanOrEqual(3);
      expect(team.snapshot().find((u) => u.id === "calisan1")!.acilisHatasi?.zaman).toBe(
        first.acilisHatasi?.zaman,
      );
      // Başka terminaller etkilenmez.
      expect(team.snapshot().find((u) => u.id === "calisan2")!.acilisHatasi).toBeUndefined();
    } finally {
      t.stop();
    }
    const calls = write.mock.calls.length;
    await new Promise((r) => setTimeout(r, 200));
    expect(write.mock.calls.length).toBe(calls); // durdurulunca yeniden deneme iptal
  });
});
