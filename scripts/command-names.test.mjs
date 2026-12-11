// Uçtan uca: yeni komut adı sarmalayıcısı eskisiyle aynı CLI'yı çalıştırır ve gerçek CLI'da aynı
// sonucu verir (komut-adlari.mjs çevirisi CLI girişine bağlı).
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { COMMANDS } from "../packages/shared/src/komut-adlari.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const FOLDER = {
  nazik: "packages/nazik/bin",
  belge: "packages/belge/bin",
  yazici: "packages/yazici/bin",
  cad: "packages/cad/bin",
  eda: "packages/eda/bin",
};
const binFolder = (old) => join(root, FOLDER[old] ?? "apps/coordinator/bin");

describe("sarmalayıcılar", () => {
  for (const [old, t] of Object.entries(COMMANDS)) {
    if (t.yeni === old) continue;
    it(`${t.yeni} ve ${old} aynı CLI'yı çağırır (sh ve cmd)`, () => {
      for (const ek of ["", ".cmd"]) {
        const d = binFolder(old);
        // Yalnız satır sonu farkı: depo aynı, diskteki kopya bayat (git, .gitattributes'tan önce yazılmış
        // ve stat'ı temiz dosyayı yeniden yazmaz; 2026-12-04 kuyruk.cmd LF kalmıştı). Düzeltme: dosyayı
        // silip `git checkout -- <dosya>`.
        expect(
          readFileSync(join(d, t.yeni + ek), "utf8"),
          `${t.yeni}${ek} / ${old}${ek} farklı; yalnız CRLF/LF ise diskteki dosyayı git'ten yeniden yazdırın`,
        ).toBe(readFileSync(join(d, old + ek), "utf8"));
      }
    });
  }
});

describe("gerçek CLI: eski ve yeni ad aynı çıktı", () => {
  const run = (cli, ...a) => {
    const r = spawnSync(process.execPath, [join(root, cli), ...a], {
      cwd: root,
      encoding: "utf8",
      timeout: 30_000,
      windowsHide: true,
    });
    return { kod: r.status, out: r.stdout, err: r.stderr };
  };

  it("doc info == belge bilgi", () => {
    const e = run("packages/belge/cli.mjs", "bilgi", "package.json");
    expect(e.kod).toBe(0);
    expect(run("packages/belge/cli.mjs", "info", "package.json")).toEqual(e);
  });

  it("throttle help == nazik yardim", () => {
    const e = run("packages/nazik/cli.mjs", "yardim");
    expect(e.out).toContain("nazik calistir");
    expect(run("packages/nazik/cli.mjs", "help")).toEqual(e);
  });

  it("eda: bilinmeyen alt komut iki adla da aynı hatayı verir", () => {
    const e = run("packages/eda/cli.mjs", "yardim");
    expect(run("packages/eda/cli.mjs", "help")).toEqual(e);
  });
});
