// Sonuç kartı: izinli kök denetimi (kaçış, gizli dosya, bağlantı), araç girdisi → kart öğesi.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resultFileResolve } from "@workspace/shared/sonuc-dosya";
import { setupResultItem } from "./result-tool";

describe("sonuç kartı", () => {
  let root: string;
  const write = (...p: string[]) => {
    const f = join(root, ...p);
    mkdirSync(join(f, ".."), { recursive: true });
    writeFileSync(f, "x");
    return f;
  };
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "ws-sonuc-"));
  });
  afterEach(() => {
    rmSync(`${root}-disari.txt`, { force: true });
    rmSync(root, { recursive: true, force: true });
  });

  it("Workspace kökünün her yerindeki dosya çözülür; gizli dosyalar ve kök dışı reddedilir", () => {
    const submit = write("projeler", "robot-projesi", "teslim", "render.png");
    const temporary = write("veri", "gecici", "is", "ekran.png");
    const output = write("veri", "ciktilar", "rapor", "rapor.pdf");
    expect(resultFileResolve(submit, root)).toBeTruthy();
    expect(resultFileResolve(temporary, root)).toBeTruthy();
    expect(resultFileResolve(output, root)).toBeTruthy();
    // Depo içi, worktree ve rastgele klasör de artık izinli.
    expect(resultFileResolve(write("projeler", "robot-projesi", "src", "a.ts"), root)).toBeTruthy();
    expect(resultFileResolve(write(".calisma", "calisan3", "sistem", "b.png"), root)).toBeTruthy();
    expect(resultFileResolve(write("rastgele", "c.pdf"), root)).toBeTruthy();
    // Kök dışı, veritabanı, gizli adlar ve .git içi reddedilir.
    expect(resultFileResolve(write("..", `${basename(root)}-disari.txt`), root)).toBeNull();
    expect(resultFileResolve(write("sistem", ".env.local"), root)).toBeNull();
    expect(resultFileResolve(write(".claude", "settings.local.json"), root)).toBeNull();
    expect(resultFileResolve(write("sistem", ".git", "HEAD"), root)).toBeNull();
    expect(resultFileResolve(write("projeler", "kol", "anahtar.pem"), root)).toBeNull();
    expect(resultFileResolve(write("veri", "workspace.db"), root)).toBeNull();
    expect(resultFileResolve(write("veri", "gecici", "is", ".env"), root)).toBeNull();
    expect(resultFileResolve(write("veri", "gecici", ".git", "config"), root)).toBeNull();
    expect(resultFileResolve(write("veri", "sirlar", "anahtar.txt"), root)).toBeNull();
    expect(resultFileResolve(join(root, "veri", "gecici", "..", "workspace.db"), root)).toBeNull();
    expect(resultFileResolve("veri/gecici/is/ekran.png", root)).toBeNull();
    expect(resultFileResolve(join(root, "veri", "gecici", "yok.png"), root)).toBeNull();
    expect(resultFileResolve(join(root, "veri", "gecici", "is"), root)).toBeNull();
  });

  it("bağlantı (junction) ile kök dışına kaçış reddedilir", () => {
    const outer = mkdtempSync(join(tmpdir(), "ws-dis-"));
    writeFileSync(join(outer, "gizli.txt"), "x");
    mkdirSync(join(root, "veri", "gecici"), { recursive: true });
    try {
      symlinkSync(outer, join(root, "veri", "gecici", "kopru"), "junction");
      expect(
        resultFileResolve(join(root, "veri", "gecici", "kopru", "gizli.txt"), root),
      ).toBeNull();
    } finally {
      rmSync(outer, { recursive: true, force: true });
    }
  });

  it("girdi kart öğesine çevrilir: dosya türü, bağlantı, kod", () => {
    const png = write("veri", "gecici", "is", "a.png");
    const mp4 = write("projeler", "p", "teslim", "film.mp4");
    const r = setupResultItem(
      {
        baslik: " Render hazır ",
        aciklama: "Üç açı.",
        dosyalar: [png, mp4],
        connections: [{ url: "http://127.0.0.1:4211/" }],
        kod: { dal: "calisan4/x", dosyalar: ["a.ts", " "] },
      },
      root,
      { id: "k1", zaman: "2026-10-22T10:00:00.000Z" },
    );
    if ("hata" in r) throw new Error(r.hata);
    expect(r.oge).toMatchObject({ kind: "sonuc", title: "Render hazır", text: "Üç açı." });
    expect(r.oge.items.map((o) => (o.kind === "dosya" ? o.fileType : o.kind))).toEqual([
      "gorsel",
      "video",
      "baglanti",
      "kod",
    ]);
    expect(r.oge.items[2]).toMatchObject({ label: "127.0.0.1:4211" });
    expect(r.oge.items[3]).toMatchObject({ branch: "calisan4/x", files: ["a.ts"] });
  });

  it("izinsiz dosya ya da http dışı bağlantı kartı açmaz, nedenini söyler", () => {
    const k = { id: "k", zaman: "z" };
    const r1 = setupResultItem(
      { baslik: "x", aciklama: "y", dosyalar: ["C:\\Windows\\win.ini"] },
      root,
      k,
    );
    expect("hata" in r1 && r1.hata).toContain("win.ini");
    const r2 = setupResultItem(
      { baslik: "x", aciklama: "y", connections: [{ url: "file:///C:/a" }] },
      root,
      k,
    );
    expect("hata" in r2).toBe(true);
  });
});
