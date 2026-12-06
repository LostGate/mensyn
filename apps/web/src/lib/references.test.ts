// Referanslar sayfası uçtan uca: disk taraması (INDEX + NEDEN + TARIF + medya), ayrıntı ve medya
// API'si; yol güvenliği (kaçış, kök dışına bağlantı, yanlış tür) sunucuda reddedilir.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET } from "@/app/api/references/file/[...path]/route";
import {
  readIndex,
  mediaAddress,
  referenceDetail,
  referenceFile,
  listReferences,
  extractWord,
  extractDescription,
} from "./references";

let ws: string;
let root: string;
const old = { ws: process.env.WORKSPACE_ROOT, db: process.env.DB_PATH };

beforeAll(() => {
  ws = mkdtempSync(join(tmpdir(), "referans-"));
  root = join(ws, "veri", "referanslar");
  const card = join(root, "arayuz", "kart-is-basligi");
  mkdirSync(card, { recursive: true });
  writeFileSync(
    join(card, "NEDEN.md"),
    '# Neden\n\nAli\'nin sözü: "başlığı küçük ve sade yap."\n',
  );
  writeFileSync(
    join(card, "TARIF.md"),
    "# Kart iş başlığı (onay #72, 2026-10-19) — tarif\n\nKaynak: https://ornek.dev/a.\n",
  );
  writeFileSync(join(card, "kart-1920.png"), "png");
  writeFileSync(join(card, "yakala.cjs"), "kod");
  const reel = join(root, "render", "reel", "kareler");
  mkdirSync(reel, { recursive: true });
  writeFileSync(
    join(root, "render", "reel", "NEDEN.md"),
    "# Neden\n\n**Işık** ve malzeme çıtası.\n",
  );
  writeFileSync(join(reel, "t10.jpg"), "jpg");
  writeFileSync(join(reel, "t2.jpg"), "jpg");
  writeFileSync(join(root, "render", "reel", "onizleme.png"), "png");
  // NEDEN/TARIF yoksa referans sayılmaz.
  mkdirSync(join(root, "ilham", "galeri"), { recursive: true });
  writeFileSync(join(root, "ilham", "galeri", "a.png"), "png");
  writeFileSync(
    join(root, "INDEX.md"),
    "# Referanslar\n\n- arayuz · kart-is-basligi · Ekip kartında küçük başlık · 2026-10-19\nrender · reel · Reel çıtası · 2026-10-20\n",
  );
  // Kökün dışındaki gizli dosya ve ona bağlantı.
  mkdirSync(join(ws, "veri", "gizli"), { recursive: true });
  writeFileSync(join(ws, "veri", "gizli", "sir.png"), "sir");
  try {
    symlinkSync(join(ws, "veri", "gizli", "sir.png"), join(card, "kacis.png"));
  } catch {
    /* Windows'ta bağlantı izni yoksa bu adım atlanır */
  }
  process.env.WORKSPACE_ROOT = ws;
  delete process.env.DB_PATH;
});

afterAll(() => {
  if (old.ws === undefined) delete process.env.WORKSPACE_ROOT;
  else process.env.WORKSPACE_ROOT = old.ws;
  if (old.db !== undefined) process.env.DB_PATH = old.db;
  rmSync(ws, { recursive: true, force: true });
});

describe("referans taraması", () => {
  it("INDEX satırlarını okur (baştaki tire olmasa da)", () => {
    const m = readIndex("- a · b · bir · iki · 2026-01-02\nc · d · üç\n# başlık");
    expect(m.get("a/b")).toEqual({ ozet: "bir · iki", tarih: "2026-01-02" });
    expect(m.get("c/d")).toEqual({ ozet: "üç", tarih: null });
    const e = readIndex("- render · kol · ışık çıtası · #ornek-proje #ışık · 2026-10-22");
    expect(e.get("render/kol")).toEqual({ ozet: "ışık çıtası", tarih: "2026-10-22" });
  });

  it("NEDEN'den tırnaklı sözü, yoksa ilk açıklamayı alır", () => {
    expect(extractWord('x\n"çok güzel olmuş bu"')).toBe("çok güzel olmuş bu");
    expect(extractWord('örnek "Thinking Orbs" reel\'i, "Yayınla" dedi')).toBe(null);
    expect(extractWord("# Neden\n\n- **Işık** ve malzeme.")).toBe(null);
    expect(extractDescription("# Neden\n\n- **Işık** ve malzeme.")).toBe("Işık ve malzeme.");
  });

  it("listeler: en yeni önce, kapak, başlık, kaynak; NEDEN/TARIF'siz klasör yok", () => {
    const l = listReferences();
    expect(l.map((r) => r.konu)).toEqual(["reel", "kart-is-basligi"]);
    const [reel, card] = l;
    expect(reel!.kapak?.yol).toBe("onizleme.png");
    expect(reel!.medya.map((m) => m.yol)).toEqual([
      "onizleme.png",
      "kareler/t2.jpg",
      "kareler/t10.jpg",
    ]);
    expect(reel!.soz).toBe(null);
    expect(reel!.aciklama).toBe("Işık ve malzeme çıtası.");
    expect(card!.baslik).toBe("Kart iş başlığı");
    expect(card!.soz).toBe("başlığı küçük ve sade yap.");
    expect(card!.kaynak).toBe("https://ornek.dev/a");
    expect(card!.ozet).toBe("Ekip kartında küçük başlık");
    expect(card!.medya.some((m) => m.yol.endsWith(".cjs"))).toBe(false);
    expect("neden" in card!).toBe(false);
  });

  it("ayrıntı NEDEN ve TARIF metnini getirir; kaçan ad null", () => {
    expect(referenceDetail("arayuz", "kart-is-basligi")?.tarif).toContain("Kart iş başlığı");
    expect(referenceDetail("..", "veri")).toBe(null);
    expect(referenceDetail("arayuz", "..")).toBe(null);
    expect(referenceDetail("arayuz", "yok")).toBe(null);
  });

  it("kök yoksa boş liste", () => {
    expect(listReferences(join(ws, "yok"))).toEqual([]);
  });
});

describe("yol güvenliği", () => {
  it("yalnız kök içindeki medya dosyası çözülür", () => {
    expect(referenceFile(["arayuz", "kart-is-basligi", "kart-1920.png"])).toBe(
      join(root, "arayuz", "kart-is-basligi", "kart-1920.png"),
    );
    expect(referenceFile(["render", "reel", "kareler", "t2.jpg"])).not.toBe(null);
    for (const bad of [
      ["arayuz", "kart-is-basligi", "NEDEN.md"],
      ["arayuz", "kart-is-basligi", "yakala.cjs"],
      ["arayuz", "..", "..", "gizli", "sir.png"],
      ["..", "gizli", "x", "sir.png"],
      ["arayuz", "kart-is-basligi", join(ws, "veri", "gizli", "sir.png")],
      ["C:", "x", "sir.png"],
      ["arayuz", "kart-is-basligi", "kacis.png"],
      ["arayuz", "kart-is-basligi", "yok.png"],
      ["a.png"],
    ]) {
      expect(referenceFile(bad), bad.join("/")).toBe(null);
    }
  });

  it("API: medya 200 ve doğru tür; kaçış ve kodlanmış kaçış 404", async () => {
    const request = (path: string[]) =>
      GET(new Request("http://x/"), { params: Promise.resolve({ path }) });
    const ok = await request(["arayuz", "kart-is-basligi", "kart-1920.png"]);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/png");
    expect(await ok.text()).toBe("png");
    expect((await request(["arayuz", "%2e%2e", "%2e%2e", "gizli", "sir.png"])).status).toBe(404);
    expect(
      (await request(["arayuz", "kart-is-basligi", "..%5c..%5c..%5cgizli%5csir.png"])).status,
    ).toBe(404);
    expect((await request(["arayuz", "kart-is-basligi", "NEDEN.md"])).status).toBe(404);
  });

  it("medya adresi her parçayı kodlar", () => {
    expect(mediaAddress("arayuz", "a b", "kareler/t 1.png")).toBe(
      "/api/references/file/arayuz/a%20b/kareler/t%201.png",
    );
  });
});
