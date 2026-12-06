import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  blenderPath,
  workerThreadLimit,
  kicadBinPath,
  versionCompare,
  versionedSetup,
} from "./makine.mjs";

/** Sahte dosya sistemi: verilen yollar (ve üst klasörleri) var. */
function fakeFs(files: string[]) {
  const exists = new Set<string>();
  for (const d of files) {
    let y = join(d);
    for (;;) {
      exists.add(y.toLowerCase());
      const upper = join(y, "..");
      if (upper === y) break;
      y = upper;
    }
  }
  return {
    var: (p: string) => exists.has(join(p).toLowerCase()),
    listele: (d: string) => {
      const k = join(d).toLowerCase() + "\\";
      const names = new Set<string>();
      for (const f of files.map((x) => join(x))) {
        if (f.toLowerCase().startsWith(k)) names.add(f.slice(k.length).split("\\")[0]!);
      }
      return [...names];
    },
  };
}

describe("isParcacigiSiniri", () => {
  it("16 çekirdekli dizüstüde 6, 4 çekirdekte 4", () => {
    expect(workerThreadLimit({}, 16)).toBe(6);
    expect(workerThreadLimit({}, 4)).toBe(4);
  });
  it("WORKSPACE_IS_PARCACIGI geçerliyse onu, geçersizse varsayılanı kullanır", () => {
    expect(workerThreadLimit({ WORKSPACE_IS_PARCACIGI: "8" }, 16)).toBe(8);
    expect(workerThreadLimit({ WORKSPACE_IS_PARCACIGI: "0" }, 16)).toBe(6);
    expect(workerThreadLimit({ WORKSPACE_IS_PARCACIGI: "abc" }, 2)).toBe(2);
  });
});

describe("surumluKurulum", () => {
  it("sürümleri sayı olarak sıralar (5.10 > 5.9)", () => {
    expect(["Blender 5.9", "Blender 5.10", "Blender 4.2"].sort(versionCompare)[0]).toBe(
      "Blender 5.10",
    );
  });
  it("dosyası olmayan sürüm klasörünü atlar", () => {
    const fs = fakeFs(["C:\\PF\\B\\Blender 5.3\\blender.exe", "C:\\PF\\B\\Blender 5.4\\oku.txt"]);
    expect(versionedSetup(["C:\\PF\\B"], /^Blender \d/, "blender.exe", fs)).toBe(
      join("C:\\PF\\B\\Blender 5.3\\blender.exe"),
    );
  });
});

describe("blenderYolu / kicadBinYolu", () => {
  const env = { ProgramFiles: "C:\\Program Files", LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local" };

  it("masaüstündeki 5.1'e bağlı kalmaz: dizüstündeki 5.3'ü bulur", () => {
    const fs = fakeFs(["C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe"]);
    expect(blenderPath(env, fs)).toBe(
      join("C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe"),
    );
  });
  it("BLENDER_PATH varsa öncelikli; dosyası yoksa aramaya düşer", () => {
    const fs = fakeFs([
      "D:\\b\\blender.exe",
      "C:\\Program Files\\Blender Foundation\\Blender 5.1\\blender.exe",
    ]);
    expect(blenderPath({ ...env, BLENDER_PATH: "D:\\b\\blender.exe" }, fs)).toBe(
      "D:\\b\\blender.exe",
    );
    expect(blenderPath({ ...env, BLENDER_PATH: "D:\\yok.exe" }, fs)).toContain("Blender 5.1");
  });
  it("KiCad kullanıcıya kurulmuşsa (%LOCALAPPDATA%\\Programs) bin klasörünü bulur", () => {
    const fs = fakeFs(["C:\\Users\\u\\AppData\\Local\\Programs\\KiCad\\10.0\\bin\\kicad-cli.exe"]);
    expect(kicadBinPath(env, fs)).toBe(
      join("C:\\Users\\u\\AppData\\Local\\Programs\\KiCad\\10.0\\bin"),
    );
  });
  it("hiçbiri yoksa null", () => {
    expect(blenderPath(env, fakeFs([]))).toBeNull();
    expect(kicadBinPath(env, fakeFs([]))).toBeNull();
  });
});
