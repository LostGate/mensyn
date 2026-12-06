// Referans silme uçtan uca: yalnız `<kök>\<alan>\<konu>` silinir (kaçış, kök, alan klasörü,
// derin yol, bağlantı reddedilir); INDEX satırı çıkar, "Geri al" klasörü ve satırı geri getirir;
// süresi dolan Geri Dönüşüm Kutusu'na gider; API aynı kökeni ve geçerli adı ister.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { POST as silPost } from "@/app/api/references/delete/route";
import { POST as geriAlPost } from "@/app/api/references/undo/route";
import {
  DELETED,
  sendPending,
  deleteReference,
  deletableFolder,
  undoDelete,
} from "./reference-delete";
import { listReferences } from "./references";

let ws: string;
let root: string;
const old = { ws: process.env.WORKSPACE_ROOT, db: process.env.DB_PATH };
const INDEX =
  "# Referanslar\r\n\r\n- arayuz · kart · Kart başlığı · 2026-10-19\r\n- render · reel · Reel · 2026-10-20\r\n";

function reference(field: string, topic: string) {
  const d = join(root, field, topic);
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "NEDEN.md"), "# Neden\n\nGüzel.\n");
  writeFileSync(join(d, "kare.png"), "png");
}

beforeEach(() => {
  if (ws) rmSync(ws, { recursive: true, force: true });
  ws = mkdtempSync(join(tmpdir(), "referans-sil-"));
  root = join(ws, "veri", "referanslar");
  reference("arayuz", "kart");
  reference("render", "reel");
  writeFileSync(join(root, "INDEX.md"), INDEX);
  mkdirSync(join(ws, "veri", "gizli", "x"), { recursive: true });
  writeFileSync(join(ws, "veri", "gizli", "x", "sir.txt"), "sir");
  process.env.WORKSPACE_ROOT = ws;
  delete process.env.DB_PATH;
});

afterAll(() => {
  if (old.ws === undefined) delete process.env.WORKSPACE_ROOT;
  else process.env.WORKSPACE_ROOT = old.ws;
  if (old.db !== undefined) process.env.DB_PATH = old.db;
  rmSync(ws, { recursive: true, force: true });
});

describe("yol güvenliği", () => {
  it("yalnız <alan>\<konu> klasörü kabul edilir", () => {
    expect(deletableFolder("arayuz", "kart", root)).toBe(join(root, "arayuz", "kart"));
    for (const [a, k] of [
      ["..", "gizli"],
      ["..", ".."],
      ["arayuz", ".."],
      ["arayuz", "."],
      ["arayuz", ""],
      ["", "kart"],
      ["arayuz", "kart/kare.png"],
      ["arayuz", "kart\..\..\..\gizli"],
      ["..\gizli", "x"],
      ["../gizli", "x"],
      ["C:", "x"],
      [join(ws, "veri", "gizli"), "x"],
      ["arayuz", join(ws, "veri", "gizli", "x")],
      [DELETED, "x"],
      ["arayuz", "yok"],
      ["arayuz", "kart "],
      ["arayuz", "kart."],
      [1, 2],
      [null, undefined],
    ] as const) {
      expect(deletableFolder(a, k, root), `${String(a)} / ${String(k)}`).toBe(null);
    }
  });

  it("dosya ve kök dışına bağlantı silinmez", () => {
    writeFileSync(join(root, "arayuz", "dosya"), "x");
    expect(deletableFolder("arayuz", "dosya", root)).toBe(null);
    let connection = true;
    try {
      symlinkSync(join(ws, "veri", "gizli", "x"), join(root, "arayuz", "kacis"), "junction");
    } catch {
      connection = false;
    }
    if (connection) {
      expect(deletableFolder("arayuz", "kacis", root)).toBe(null);
      expect(deleteReference("arayuz", "kacis", root).ok).toBe(false);
    }
    expect(readFileSync(join(ws, "veri", "gizli", "x", "sir.txt"), "utf8")).toBe("sir");
  });

  it("geçersiz silme diske dokunmaz", () => {
    expect(deleteReference("..", "gizli", root)).toEqual({ ok: false, neden: "gecersiz" });
    expect(existsSync(join(ws, "veri", "gizli", "x", "sir.txt"))).toBe(true);
    expect(existsSync(join(root, DELETED))).toBe(false);
    expect(readFileSync(join(root, "INDEX.md"), "utf8")).toBe(INDEX);
  });
});

describe("silme ve geri alma", () => {
  it("siler: listeden ve INDEX'ten çıkar, klasör bekleme alanında", () => {
    const s = deleteReference("arayuz", "kart", root);
    expect(s.ok).toBe(true);
    expect(existsSync(join(root, "arayuz", "kart"))).toBe(false);
    expect(listReferences(root).map((r) => r.konu)).toEqual(["reel"]);
    expect(readFileSync(join(root, "INDEX.md"), "utf8")).toBe(
      "# Referanslar\r\n\r\n- render · reel · Reel · 2026-10-20\r\n",
    );
    expect(readdirSync(join(root, DELETED))).toHaveLength(1);
  });

  it("geri alır: klasör ve INDEX satırı eski yerinde", () => {
    const s = deleteReference("arayuz", "kart", root);
    if (!s.ok) throw new Error("silinemedi");
    expect(undoDelete(s.kimlik, root)).toEqual({ ok: true, alan: "arayuz", konu: "kart" });
    expect(readFileSync(join(root, "arayuz", "kart", "kare.png"), "utf8")).toBe("png");
    expect(readFileSync(join(root, "INDEX.md"), "utf8")).toBe(INDEX);
    expect(readdirSync(join(root, DELETED))).toHaveLength(0);
    expect(undoDelete(s.kimlik, root)).toEqual({ ok: false, neden: "yok" });
  });

  it("aynı adla yeni referans varsa geri alma ezmez", () => {
    const s = deleteReference("arayuz", "kart", root);
    if (!s.ok) throw new Error("silinemedi");
    reference("arayuz", "kart");
    expect(undoDelete(s.kimlik, root)).toEqual({ ok: false, neden: "dolu" });
  });

  it("geçersiz kimlikle bekleme alanı dışına çıkılmaz", () => {
    for (const k of ["..", "../..", "1", join(ws, "veri"), "1234567890123-zzzzzzzz"])
      expect(undoDelete(k, root)).toEqual({ ok: false, neden: "yok" });
  });

  it("süresi dolan Geri Dönüşüm Kutusu'na gider; süresi dolmayan bekler", async () => {
    const s = deleteReference("arayuz", "kart", root);
    if (!s.ok) throw new Error("silinemedi");
    const sent: string[] = [];
    const send = async (y: string[]) => {
      sent.push(...y);
      for (const p of y) rmSync(p, { recursive: true });
    };
    expect(await sendPending(root, { gonder: send })).toBe(0);
    expect(await sendPending(root, { gonder: send, simdi: Date.now() + 60_000 })).toBe(1);
    expect(sent).toEqual([join(root, DELETED, s.kimlik, "kart")]);
    expect(readdirSync(join(root, DELETED))).toHaveLength(0);
    expect(undoDelete(s.kimlik, root).ok).toBe(false);
  });
});

describe("API", () => {
  const request = (body: unknown, origin?: string) =>
    new Request("http://127.0.0.1:3000/api", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        host: "127.0.0.1:3000",
        ...(origin ? { origin } : {}),
      },
      body: JSON.stringify(body),
    });

  it("sil + geri al uçtan uca; kaçış 404, yabancı köken 403", async () => {
    expect((await silPost(request({ area: "..", topic: "gizli" }))).status).toBe(404);
    expect((await silPost(request({ area: "arayuz" }))).status).toBe(400);
    expect(
      (await silPost(request({ area: "arayuz", topic: "kart" }, "http://kotu.site"))).status,
    ).toBe(403);
    const r = await silPost(request({ area: "arayuz", topic: "kart" }, "http://127.0.0.1:3000"));
    expect(r.status).toBe(200);
    const { id: identity } = (await r.json()) as { id: string };
    expect(existsSync(join(root, "arayuz", "kart"))).toBe(false);
    const g = await geriAlPost(request({ id: identity }));
    expect(g.status).toBe(200);
    expect(existsSync(join(root, "arayuz", "kart", "NEDEN.md"))).toBe(true);
    expect((await geriAlPost(request({ id: identity }))).status).toBe(404);
  });
});
