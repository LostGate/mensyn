import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type ArchiveEnvironment,
  archiveRun,
  archiveActivate,
  archiveList,
  fromArchiveResolve,
  fromArchiveResolveAbsolute,
  backFetch,
  keepAdjust,
} from "./teslim-arsivi";
import { resultFileResolve } from "./sonuc-dosya";
import { deliveryRoots, listDeliveries } from "./teslimler";

const DAY = 24 * 60 * 60_000;
const NOW = new Date("2026-11-25T12:00:00Z");

let w: string;
let environment: ArchiveEnvironment;

function file(path: string, ageDay: number, content = path): string {
  const full = join(w, path);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, content);
  const t = new Date(NOW.getTime() - ageDay * DAY);
  utimesSync(full, t, t);
  return full;
}

beforeEach(() => {
  w = mkdtempSync(join(tmpdir(), "arsiv-"));
  file("projeler/kol/teslim/yeni.pdf", 3);
  file("projeler/kol/teslim/render/eski.png", 20);
  file("projeler/kol/teslim/render/onay.png", 40);
  file("projeler/kol/teslim/sinirda.pdf", 13.9);
  file("veri/ciktilar/odev/rapor.pdf", 30);
  file("veri/ciktilar/odev/sakla.docx", 30);
  const data = join(w, "veri");
  environment = {
    workspaceRoot: w,
    veri: data,
    roots: deliveryRoots(w, [], join(data, "ciktilar")),
    icerikKaydi: join(data, "teslim-kaydi.json"),
  };
  archiveActivate(data, true);
});
afterEach(() => rmSync(w, { recursive: true, force: true }));

const protectedValue = () => [join(w, "projeler/kol/teslim/render/onay.png")];

describe("teslim arşivi", () => {
  it("ayar kapalıyken yalnız kuru çalışır, hiçbir dosyaya dokunmaz", async () => {
    archiveActivate(environment.veri, false);
    const s = await archiveRun(environment, { simdi: NOW });
    expect(s.kuru).toBe(true);
    expect(s.tasinan.map((g) => g.path).sort()).toEqual([
      "odev/rapor.pdf",
      "odev/sakla.docx",
      "render/eski.png",
      "render/onay.png",
    ]);
    expect(existsSync(join(w, "projeler/kol/teslim/render/eski.png"))).toBe(true);
    expect(archiveList(environment.veri)).toEqual([]);
  });

  it("14 günden eskiyi arşive taşır; sakla, açık kart ve yeni dosyalar kalır", async () => {
    keepAdjust(environment.veri, "genel/odev/sakla.docx", true);
    const s = await archiveRun(environment, { simdi: NOW, korunan: protectedValue() });
    expect(s.kuru).toBe(false);
    expect(s.tasinan.map((g) => `${g.project}/${g.path}`).sort()).toEqual([
      "genel/odev/rapor.pdf",
      "kol/render/eski.png",
    ]);
    expect(s.atlanan.map((a) => a.sebep).sort()).toEqual(["onay-karti", "sakla"]);
    // Özgün klasör yapısı korunur.
    expect(existsSync(join(w, "veri/arsiv/teslim/projeler/kol/render/eski.png"))).toBe(true);
    expect(existsSync(join(w, "veri/arsiv/teslim/ciktilar/odev/rapor.pdf"))).toBe(true);
    expect(existsSync(join(w, "projeler/kol/teslim/render/eski.png"))).toBe(false);
    // Listede artık yok; sınırdaki (13.9 gün) kaldı.
    const list = listDeliveries(environment.roots, null).map((f) => f.path);
    expect(list).toContain("sinirda.pdf");
    expect(list).not.toContain("render/eski.png");
    // Eski bağlantılar arşive yönlenir.
    expect(fromArchiveResolve(environment.veri, "kol", "render/eski.png")).toMatch(
      /arsiv[\\/]teslim/,
    );
    expect(
      fromArchiveResolveAbsolute(environment.veri, join(w, "veri/ciktilar/odev/rapor.pdf")),
    ).toMatch(/ciktilar[\\/]odev[\\/]rapor\.pdf$/);
    // Sonuç kartındaki mutlak eski yol da arşivdeki dosyaya çözülür.
    expect(resultFileResolve(join(w, "projeler", "kol", "teslim", "render", "eski.png"), w)).toBe(
      realpathSync.native(
        join(w, "veri", "arsiv", "teslim", "projeler", "kol", "render", "eski.png"),
      ),
    );
    const log = readFileSync(join(w, "veri/arsiv/teslim/gunluk.jsonl"), "utf8");
    expect(log).toContain('"olay":"arsivlendi"');
  });

  it("geri getir dosyayı eski yerine koyar; 14 gün dolmadan yeniden arşivlenmez", async () => {
    await archiveRun(environment, { simdi: NOW, korunan: protectedValue() });
    const place = backFetch(environment, "kol", "render/eski.png", NOW);
    expect(place).toBe(join(w, "projeler", "kol", "teslim", "render", "eski.png"));
    expect(readFileSync(place, "utf8")).toBe("projeler/kol/teslim/render/eski.png");
    expect(fromArchiveResolve(environment.veri, "kol", "render/eski.png")).toBeNull();
    const second = await archiveRun(environment, {
      simdi: new Date(NOW.getTime() + 5 * DAY),
      korunan: protectedValue(),
    });
    expect(second.atlanan.find((a) => a.path === "render/eski.png")?.sebep).toBe("geri-getirildi");
    const third = await archiveRun(environment, {
      simdi: new Date(NOW.getTime() + 15 * DAY),
      korunan: protectedValue(),
    });
    expect(third.tasinan.map((g) => g.path)).toContain("render/eski.png");
  });

  it("eski yerinde aynı adlı dosya varsa geri getirme üzerine yazmaz", async () => {
    await archiveRun(environment, { simdi: NOW });
    file("projeler/kol/teslim/render/eski.png", 0, "yeni sürüm");
    expect(() => backFetch(environment, "kol", "render/eski.png")).toThrow(/aynı adda/);
    expect(readFileSync(join(w, "projeler/kol/teslim/render/eski.png"), "utf8")).toBe("yeni sürüm");
  });

  it("arşivde 1 yılı dolanı Geri Dönüşüm Kutusu'na gönderir, kalıcı silmez", async () => {
    await archiveRun(environment, { simdi: NOW });
    // 364. gün: henüz gitmez.
    const before = await archiveRun(environment, { simdi: new Date(NOW.getTime() + 364 * DAY) });
    expect(before.geriDonusume).toEqual([]);
    const outgoing: string[] = [];
    const s = await archiveRun(environment, {
      simdi: new Date(NOW.getTime() + 366 * DAY),
      gonder: async (y) => {
        outgoing.push(...y);
      },
    });
    expect(s.geriDonusume.length).toBe(4);
    expect(outgoing.every((y) => y.includes(join("arsiv", "teslim")))).toBe(true);
    // 364. günde arşive giren iki dosya kalır (onların yılı arşivlendiği günden sayılır).
    expect(
      archiveList(environment.veri)
        .map((g) => g.path)
        .sort(),
    ).toEqual(["sinirda.pdf", "yeni.pdf"]);
  });
});
