// Onay kartı önizlemesi Workspace kökünün her yerinden (gizli dosyalar hariç) ve yalnız görsel/video olarak sunulur.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { previewFile, previewType } from "./approvals";

let root: string;
let old: string | undefined;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "onizleme-"));
  mkdirSync(join(root, "veri", "gecici", "is"), { recursive: true });
  mkdirSync(join(root, "veri", "gizli"), { recursive: true });
  writeFileSync(join(root, "veri", "gecici", "is", "ekran.png"), "png");
  writeFileSync(join(root, "veri", "gecici", "is", "not.txt"), "x");
  writeFileSync(join(root, "veri", "gizli", "sir.png"), "png");
  mkdirSync(join(root, ".calisma", "calisan3", "sistem"), { recursive: true });
  writeFileSync(join(root, ".calisma", "calisan3", "sistem", "onizleme.png"), "png");
  mkdirSync(join(root, "sistem", "teslim"), { recursive: true });
  writeFileSync(join(root, "sistem", "teslim", ".env.png"), "png");
  writeFileSync(join(root, "sistem", "teslim", "secret-ekran.png"), "png");
  old = process.env.WORKSPACE_ROOT;
  process.env.WORKSPACE_ROOT = root;
});

afterAll(() => {
  if (old === undefined) delete process.env.WORKSPACE_ROOT;
  else process.env.WORKSPACE_ROOT = old;
  rmSync(root, { recursive: true, force: true });
});

describe("onay önizlemesi", () => {
  it("türü uzantı ve adresten çıkarır", () => {
    expect(previewType("http://127.0.0.1:4401/")).toBe("adres");
    expect(previewType("C:\a\b.webp")).toBe("gorsel");
    expect(previewType("C:\a\b.mp4")).toBe("video");
    expect(previewType("C:\a\b.pdf")).toBe("dosya");
    expect(previewType(null)).toBe(null);
  });

  it("Workspace kökünün her yerindeki görsel sunulur; gizli, metin, kök dışı ve olmayan dosya sunulmaz", () => {
    const real = (p: string) => realpathSync.native(p);
    expect(previewFile(join(root, "veri", "gecici", "is", "ekran.png"))).toBe(
      real(join(root, "veri", "gecici", "is", "ekran.png")),
    );
    // Eskiden izinli olmayan klasörler de (worktree, rastgele klasör) artık sunulur.
    expect(previewFile(join(root, "veri", "gizli", "sir.png"))).toBe(
      real(join(root, "veri", "gizli", "sir.png")),
    );
    expect(previewFile(join(root, ".calisma", "calisan3", "sistem", "onizleme.png"))).toBe(
      real(join(root, ".calisma", "calisan3", "sistem", "onizleme.png")),
    );
    expect(previewFile(join(root, "veri", "gecici", "..", "gizli", "sir.png"))).toBe(
      real(join(root, "veri", "gizli", "sir.png")),
    );
    // Gizli adlar, görsel olmayan, olmayan ve kök dışı dosya sunulmaz.
    expect(previewFile(join(root, "sistem", "teslim", ".env.png"))).toBe(null);
    expect(previewFile(join(root, "sistem", "teslim", "secret-ekran.png"))).toBe(null);
    expect(previewFile(join(root, "veri", "gecici", "is", "not.txt"))).toBe(null);
    expect(previewFile(join(root, "veri", "gecici", "is", "yok.png"))).toBe(null);
    expect(previewFile(join(root, "..", "disari.png"))).toBe(null);
  });
});
