// Rol modeli oturum açılışında güncel dosyadan (2026-11-11): terminal sunucusu canlı güncellemede
// yeniden başlamadığı için bellekteki rol eski paketten kalıyordu; Mochi (calisan6) Fable 5.2'ye
// geçtikten sonra da her oturum yenilemesinde `--model claude-opus-5-5` ile açıldı.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { MODEL_IDS, teamRoleList } from "@workspace/shared";
import type * as Shared from "@workspace/shared";
import { createLogger } from "../logger";
import {
  ROLE_MODELS_FILE,
  TeamTerminals,
  teamFolder,
  currentRole,
  writeRoleModels,
} from "./terminals";

// Terminal sunucusunun belleğindeki eski paket: calisan6 hâlâ Opus. teamRoleList() (koordinatörün
// açılışta yazdığı güncel paket) gerçek değerinde kalır.
vi.mock("@workspace/shared", async (original) => {
  const m = await original<typeof Shared>();
  return {
    ...m,
    workerRole: (id: string) =>
      id === "calisan6" ? { ...m.workerRole(id), model: m.MODEL_IDS.opus } : m.workerRole(id),
  };
});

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

const worker6 = teamRoleList().find((r) => r.id === "calisan6")!;

describe("rol modeli dosyası", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-rol-modeli-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("koordinatörün yazdığı model bellekteki eski modelin yerine geçer", () => {
    expect(worker6.model).toBe(MODEL_IDS.fable52);
    const old = { ...worker6, model: MODEL_IDS.opus };
    expect(currentRole(tmp, old).model).toBe(MODEL_IDS.opus);
    writeRoleModels(tmp);
    expect(currentRole(tmp, old).model).toBe(MODEL_IDS.fable52);
  });

  it("bozuk dosya ya da eksik rol bellekteki değeri bozmaz", () => {
    const d = join(tmp, "bozuk");
    mkdirSync(d);
    const old = { ...worker6, model: MODEL_IDS.opus };
    writeFileSync(join(d, ROLE_MODELS_FILE), "{");
    expect(currentRole(d, old)).toBe(old);
    writeFileSync(join(d, ROLE_MODELS_FILE), JSON.stringify({ calisan1: "x", calisan6: 5 }));
    expect(currentRole(d, old)).toBe(old);
  });
});

describe.skipIf(!windows)("oturum yenilemede güncel model (uçtan uca)", () => {
  const tmp = mkdtempSync(join(tmpdir(), "ws-rol-modeli-e2e-"));
  const oldEnv = { ...process.env };
  afterAll(async () => {
    process.env = oldEnv;
    await new Promise((r) => setTimeout(r, 500));
    try {
      rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      // geçici klasör; sistem temizler
    }
  });

  it("calisan6 oturum yenilendiğinde --model claude-fable-5-2 alır", async () => {
    const args = join(tmp, "argumanlar.jsonl");
    process.env.WORKSPACE_CLAUDE_EXE = process.execPath;
    process.env.WORKSPACE_CLAUDE_PRE_ARGS = JSON.stringify([
      join(testProcessDir, "fake-claude.mjs"),
    ]);
    process.env.FAKE_CLAUDE_ARGS = args;
    const root = join(tmp, "kok");
    mkdirSync(root, { recursive: true });
    const data = join(tmp, "veri");
    const log = createLogger(join(tmp, "logs"), "t.log");
    const team = new TeamTerminals(root, data, log, join(tmp, "projects"));
    const openings = () =>
      existsSync(args)
        ? readFileSync(args, "utf8")
            .trim()
            .split("\n")
            .map((s) => JSON.parse(s) as string[])
        : [];
    const model = (a: string[]) => a[a.indexOf("--model") + 1];
    const open = () => team.snapshot().find((u) => u.id === "calisan6")?.open;
    try {
      const t = team.get("calisan6")!;
      // Dosya yokken bellekteki (eski paketteki) model kullanılır.
      t.start(true);
      await wait(() => open() && openings().length === 1);
      expect(model(openings()[0]!)).toBe(MODEL_IDS.opus);
      // Koordinatör yeni kodla açılır, güncel modelleri yazar; terminal sunucusu aynı süreç.
      writeRoleModels(teamFolder(data));
      t.restart("is_degisimi");
      await wait(() => open() && openings().length === 2);
      const fresh = openings()[1]!;
      expect(fresh).toContain("--session-id");
      expect(model(fresh)).toBe(MODEL_IDS.fable52);
      expect(model(fresh)).toBe("claude-fable-5-2");
    } finally {
      team.stopAll();
    }
  }, 30_000);
});
