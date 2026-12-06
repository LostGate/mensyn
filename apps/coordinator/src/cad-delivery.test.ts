import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { copyApprovedCad } from "./cad-delivery";
import { git } from "./git/worktree";

describe("onaylanan CAD dosyalarının projeye yazılması", () => {
  let root: string;
  let repo: string;
  let outputs: string;
  const now = new Date("2026-09-27T10:00:00Z");

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "ws-cadt-"));
    repo = join(root, "projeler", "kol");
    outputs = join(root, "veri", "ciktilar", "t1");
    mkdirSync(join(repo, "donanim", "mekanik", "cad"), { recursive: true });
    mkdirSync(outputs, { recursive: true });
    await git(["init", "-q", "-b", "main", repo], root);
    writeFileSync(join(repo, ".gitignore"), "donanim/mekanik/cad/\n");
    writeFileSync(join(repo, "donanim", "mekanik", "cad", "braket.SLDPRT"), "eski");
    writeFileSync(join(outputs, "braket.SLDPRT"), "yeni");
    writeFileSync(join(outputs, "braket.stl"), "stl");
    writeFileSync(join(outputs, "onizleme.png"), "png");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("CAD dosyaları git dışı CAD klasörüne yazılır; eski sürüm depo/_onceki'ye; görseller yazılmaz", async () => {
    const r = await copyApprovedCad(repo, "kol", outputs, root, now);
    expect(r.targetDir).toBe("donanim/mekanik/cad");
    expect(r.copied.sort()).toEqual([
      "donanim/mekanik/cad/braket.SLDPRT",
      "donanim/mekanik/cad/braket.stl",
    ]);
    const cad = join(repo, "donanim", "mekanik", "cad");
    expect(readFileSync(join(cad, "braket.SLDPRT"), "utf8")).toBe("yeni");
    expect(existsSync(join(cad, "onizleme.png"))).toBe(false);
    const old = join(root, "depo", "_onceki", "2026-09-27", "kol", "donanim", "mekanik", "cad");
    expect(readFileSync(join(old, "braket.SLDPRT"), "utf8")).toBe("eski");
  });

  it("hedef git'te izleniyorsa yazılmaz (ana çalışma ağacı temiz kalır)", async () => {
    writeFileSync(join(repo, ".gitignore"), "# boş\n");
    const r = await copyApprovedCad(repo, "kol", outputs, root, now);
    expect(r.copied).toEqual([]);
    expect(r.skipped.length).toBe(2);
    expect(readFileSync(join(repo, "donanim", "mekanik", "cad", "braket.SLDPRT"), "utf8")).toBe(
      "eski",
    );
  });

  it("projede CAD klasörü yoksa hiçbir şey yazılmaz", async () => {
    rmSync(join(repo, "donanim"), { recursive: true, force: true });
    const r = await copyApprovedCad(repo, "kol", outputs, root, now);
    expect(r.targetDir).toBeNull();
    expect(r.copied).toEqual([]);
  });
});
