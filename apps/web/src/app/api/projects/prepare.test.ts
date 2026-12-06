import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { prepareFolder, protectedFolder, slugOf } from "./prepare";

const root = mkdtempSync(join(tmpdir(), "proje-hazirla-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const recordCount = (path: string) =>
  Number(
    execFileSync("git", ["rev-list", "--count", "HEAD"], { cwd: path, windowsHide: true })
      .toString()
      .trim(),
  );

describe("yeni proje klasörü", () => {
  it("Türkçe addan kısa ad", () => {
    expect(slugOf("Maker Sepeti")).toBe("maker-sepeti");
    expect(slugOf("Çiçekçi Üğür")).toBe("cicekci-ugur");
    expect(slugOf("!!!")).toBe("proje");
  });

  it("olmayan klasörü oluşturur ve ilk kaydı alır", async () => {
    const path = join(root, "yeni");
    expect(await prepareFolder(path)).toBe("hazirlandi");
    expect(existsSync(join(path, ".git"))).toBe(true);
    expect(recordCount(path)).toBe(1);
  });

  it("dosyalı ama git'siz klasörü dosyalara dokunmadan hazırlar", async () => {
    const path = join(root, "dosyali");
    mkdirSync(path);
    writeFileSync(join(path, "not.txt"), "merhaba");
    expect(await prepareFolder(path)).toBe("hazirlandi");
    const files = execFileSync("git", ["ls-files"], { cwd: path, windowsHide: true })
      .toString()
      .trim();
    expect(files).toBe("not.txt");
  });

  it("zaten depo olan klasöre dokunmaz", async () => {
    const path = join(root, "yeni");
    expect(await prepareFolder(path)).toBe("hazir");
    expect(recordCount(path)).toBe(1);
  });

  it("kişisel eşitlenen klasörler reddedilir", () => {
    expect(protectedFolder("C:/Users/a/OneDrive/x")).toBe(true);
    expect(protectedFolder("C:/Users/a/Masaüstü")).toBe(true);
    expect(protectedFolder("D:/Projeler/x")).toBe(false);
  });
});
