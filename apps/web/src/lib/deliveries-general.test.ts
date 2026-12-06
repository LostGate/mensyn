import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "@workspace/db";
import { defaultMigrationsFolder } from "@workspace/db/migrations";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GENERAL_KEY, deliveryRoots, listDeliveries, resolveDelivery } from "./deliveries";

// "Genel" kök: projeye bağlı olmayan çıktılar (veri\ciktilar\<konu>\); görev UUID'li eski klasörler hariç.
let ws: string;
let outputs: string;
const UUID = "ef8f471d-678c-4acb-8b0a-d88c1e30b395";

beforeAll(() => {
  ws = mkdtempSync(join(tmpdir(), "teslim-genel-"));
  outputs = join(ws, "veri", "ciktilar");
  mkdirSync(join(outputs, "staj-defteri"), { recursive: true });
  mkdirSync(join(outputs, "roblox-arastirma"), { recursive: true });
  mkdirSync(join(outputs, UUID), { recursive: true });
  writeFileSync(join(outputs, "staj-defteri", "defter.docx"), "d");
  writeFileSync(join(outputs, "roblox-arastirma", "rapor.md"), "# r");
  writeFileSync(join(outputs, UUID, "eski.pdf"), "e");
  mkdirSync(join(ws, "projeler", "robot-projesi", "teslim"), { recursive: true });
  writeFileSync(join(ws, "projeler", "robot-projesi", "teslim", "a.pdf"), "a");
});
let close: (() => void) | null = null;
afterAll(() => {
  close?.();
  rmSync(ws, { recursive: true, force: true });
});

describe("Genel teslim kökü", () => {
  it("konu klasörlerindeki dosyaları nötr renkle listeler; UUID klasörünü atlar", () => {
    const roots = deliveryRoots(ws, [], outputs);
    const general = roots.find((r) => r.key === GENERAL_KEY)!;
    expect(general).toMatchObject({ name: "Genel", accentColor: "neutral" });
    const files = listDeliveries(roots).filter((f) => f.project === GENERAL_KEY);
    expect(files.map((f) => f.path).sort()).toEqual([
      "roblox-arastirma/rapor.md",
      "staj-defteri/defter.docx",
    ]);
    // proje teslimleri de duruyor
    expect(listDeliveries(roots).some((f) => f.project === "robot-projesi")).toBe(true);
  });

  it("dosya çözümü konu klasöründe çalışır; UUID klasörü ve kaçış reddedilir", () => {
    const roots = deliveryRoots(ws, [], outputs);
    expect(resolveDelivery(roots, GENERAL_KEY, ["staj-defteri", "defter.docx"])).toBe(
      join(outputs, "staj-defteri", "defter.docx"),
    );
    expect(resolveDelivery(roots, GENERAL_KEY, [UUID, "eski.pdf"])).toBeNull();
    expect(resolveDelivery(roots, GENERAL_KEY, ["..", "..", "projeler"])).toBeNull();
  });

  it("çıktı klasörü yoksa Genel kökü eklenmez", () => {
    expect(deliveryRoots(ws, [], join(ws, "yok")).some((r) => r.key === GENERAL_KEY)).toBe(false);
  });
});

describe("Teslimler API (uçtan uca)", () => {
  it("veri\\ciktilar\\<konu>\\ köküne konan dosya liste ucunda görünür, dosya ucu sunar, UUID klasörünü sunmaz", async () => {
    const old = { ...process.env };
    process.env.WORKSPACE_ROOT = ws;
    process.env.DB_PATH = join(ws, "veri", "workspace.db");
    // geçici DB (şema kurulu, proje yok); uç getDb() ile bunu kullanır
    const open = openDatabase({
      path: process.env.DB_PATH,
      migrationsFolder: defaultMigrationsFolder(),
    });
    close = () => open.sqlite.close();
    (globalThis as { __workspaceDb?: unknown }).__workspaceDb = open.db;
    try {
      writeFileSync(join(outputs, "staj-defteri", "yeni.docx"), "yeni");
      const list = await import("@/app/api/deliveries/route");
      const body = await list.GET().json();
      expect(body.projects).toContainEqual({
        key: GENERAL_KEY,
        name: "Genel",
        accentColor: "neutral",
      });
      expect(
        body.files.some(
          (f: { project: string; path: string }) =>
            f.project === GENERAL_KEY && f.path === "staj-defteri/yeni.docx",
        ),
      ).toBe(true);
      const file = await import("@/app/api/deliveries/file/[project]/[...path]/route");
      const ok = await file.GET(new Request("http://127.0.0.1/x?download"), {
        params: Promise.resolve({ project: GENERAL_KEY, path: ["staj-defteri", "yeni.docx"] }),
      });
      expect(ok.status).toBe(200);
      expect(await ok.text()).toBe("yeni");
      const uuid = await file.GET(new Request("http://127.0.0.1/x"), {
        params: Promise.resolve({ project: GENERAL_KEY, path: [UUID, "eski.pdf"] }),
      });
      expect(uuid.status).toBe(404);
    } finally {
      process.env = old;
      delete (globalThis as { __workspaceDb?: unknown }).__workspaceDb;
    }
  }, 60_000);
});
