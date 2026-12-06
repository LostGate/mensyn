import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { deliveryRoots, listDeliveries } from "./deliveries";
import { SILENT_MS, packageCandidates, packUp } from "./delivery-package";

let ws: string;
const old = new Date(2026, 0, 1);
const remove = async (paths: string[]) => {
  for (const y of paths) rmSync(y, { recursive: true, force: true });
};

function write(path: string, content = "x", time = old) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, content);
  utimesSync(path, time, time);
}

function zipInputs(zip: string): string[] {
  const script = [
    "Add-Type -AssemblyName System.IO.Compression.FileSystem",
    "$z = [IO.Compression.ZipFile]::OpenRead($env:WS_ZIP)",
    "$z.Entries | ForEach-Object { $_.FullName }",
    "$z.Dispose()",
  ].join("\n");
  return execFileSync("powershell.exe", ["-NoProfile", "-Command", script], {
    env: { ...process.env, WS_ZIP: zip },
    encoding: "utf8",
    windowsHide: true,
  })
    .split(/\r?\n/)
    .filter(Boolean)
    .sort();
}

beforeEach(() => {
  ws = mkdtempSync(join(tmpdir(), "paketle-"));
  const t = join(ws, "projeler", "kol", "teslim");
  write(join(t, "rapor.pdf"));
  write(join(t, "parcalar", "govde.stl"));
  write(join(t, "parcalar", "alt", "kapak.step"));
  write(join(t, "tek", "yalniz.glb"));
  write(join(t, ".gizli", "a.txt"));
  write(join(t, ".gizli", "b.txt"));
  // Yazımı süren klasör: son dosya yeni.
  write(join(t, "yaziliyor", "a.png"));
  write(join(t, "yaziliyor", "b.png"), "x", new Date());
  // Genel kök: konu klasörleri; görev UUID klasörü atlanır.
  const c = join(ws, "veri", "ciktilar");
  write(join(c, "staj", "v1.docx"));
  write(join(c, "staj", "v2.docx"));
  write(join(c, "ef8f471d-678c-4acb-8b0a-d88c1e30b395", "a.pdf"));
  write(join(c, "ef8f471d-678c-4acb-8b0a-d88c1e30b395", "b.pdf"));
});
afterEach(() => rmSync(ws, { recursive: true, force: true }));

const roots = () => deliveryRoots(ws, [], join(ws, "veri", "ciktilar"));

describe("paketAdaylari", () => {
  it("yalnız kökteki, çok dosyalı, sessiz, gizli olmayan klasörleri seçer", () => {
    const names = packageCandidates(roots()).map((a) =>
      a.klasor.slice(ws.length + 1).replace(/\\/g, "/"),
    );
    expect(names.sort()).toEqual(["projeler/kol/teslim/parcalar", "veri/ciktilar/staj"]);
  });

  it("sessizlik süresi dolunca yazılan klasör de aday olur", () => {
    const later = Date.now() + SILENT_MS + 1000;
    expect(packageCandidates(roots(), later).some((a) => a.klasor.endsWith("yaziliyor"))).toBe(true);
  });
});

describe.runIf(process.platform === "win32")("paketle", () => {
  it("her iş tek dosya: klasör zip olur, alt yollar korunur, liste tek kayıt gösterir", async () => {
    const candidates = packageCandidates(roots());
    expect(await packUp(candidates, remove)).toBe(2);
    const t = join(ws, "projeler", "kol", "teslim");
    expect(existsSync(join(t, "parcalar"))).toBe(false);
    expect(zipInputs(join(t, "parcalar.zip"))).toEqual(["alt/kapak.step", "govde.stl"]);

    const paths = listDeliveries(roots(), null)
      .filter((f) => f.project === "kol")
      .map((f) => f.path)
      .sort();
    expect(paths).toEqual([
      "parcalar.zip",
      "rapor.pdf",
      "tek/yalniz.glb",
      "yaziliyor/a.png",
      "yaziliyor/b.png",
    ]);
  }, 60_000);

  it("aynı iş yeniden teslim edilince var olan zip'e ekler ve aynı adlıyı yeniler", async () => {
    const t = join(ws, "projeler", "kol", "teslim");
    await packUp(packageCandidates(roots()), remove);
    write(join(t, "parcalar", "govde.stl"), "yeni");
    write(join(t, "parcalar", "ek.3mf"));
    await packUp(packageCandidates(roots()), remove);
    expect(zipInputs(join(t, "parcalar.zip"))).toEqual([
      "alt/kapak.step",
      "ek.3mf",
      "govde.stl",
    ]);
  }, 60_000);
});
