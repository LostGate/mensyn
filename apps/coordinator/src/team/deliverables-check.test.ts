// Teslim klasörü denetimi: ara malzeme sınıflaması, eski sürüm, zaman süzgeci ve `task submit` uyarısı.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assignTask } from "./task-ledger";
import { run, type Environment } from "../cli/task";
import {
  intermediateReason,
  olderVersions,
  scanDeliverables,
  taskDeliverablesDir,
  warningText,
} from "./deliverables-check";

let root: string;
const put = (rel: string) => {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, "x");
};
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "teslim-denetim-"));
  mkdirSync(join(root, "system", "deliverables"), { recursive: true });
  mkdirSync(join(root, "projects", "demo", "deliverables"), { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("intermediateReason", () => {
  it.each([
    "logo-referanslar/1-linear.png",
    "tanitim/referanslar/NEDEN.md",
    "logo/kaynak/final.py",
    "tanitim/kareler/16x9-1.png",
    "kurulum/kanit/05-bitis.png",
    "temalar/olcum/kontrast.md",
    "logo/animasyon/png-dizisi/0001.png",
    "firmware/eski/robot-0.9.hex",
  ])("ara klasör: %s", (p) => expect(intermediateReason(p)).toMatch(/folder/));

  it.each([
    "onboarding/cita.md",
    "beyin/diff.md",
    "tanitim/NEDEN.md",
    "kurulum/inno-setup.log",
    "betik/render.py",
  ])("çalışma dosyası: %s", (p) => expect(intermediateReason(p)).not.toBeNull());

  it.each([
    "ayarlar/ayarlar-profil-1920x1080.png",
    "sohbet/once-1366.png",
    "logo/after-2x.png",
    "mobil-390.png",
  ])("ekran görüntüsü: %s", (p) => expect(intermediateReason(p)).toBe("screenshot"));

  it.each([
    "Hub_Raporu.pdf",
    "mensyn-tanitim/mensyn-tanitim-16x9.mp4",
    "Sample Robotics-Logo-Paketi.zip",
    "kurulum/Mensyn-Setup.exe",
    "render-final/rb6-eklem-2400x1800.png",
    "logo/svg/acilis-acik.svg",
    "shield-kutusu/stl/govde-v2.1.stl",
    "guncelleme/Guncelle.ps1",
    "taban-kutusu-taslak/step/alt-tava.step",
    "logo/OKU.md",
    "logo/png/acilis-acik-1920.png",
  ])("son teslim: %s", (p) => expect(intermediateReason(p)).toBeNull());
});

describe("olderVersions", () => {
  it("aynı adın düşük sürümleri", () => {
    const old = olderVersions([
      "rapor-v1.pdf",
      "rapor-v2.pdf",
      "Sunum-v3.pdf",
      "Sunum-v4.pdf",
      "kol-v2.xlsx",
      "tek.pdf",
    ]);
    expect([...old].sort()).toEqual(["Sunum-v3.pdf", "rapor-v1.pdf"]);
  });
  it("farklı uzantı ayrı sayılır", () => {
    expect(olderVersions(["taslak-v1.docx", "taslak-v2.pdf"]).size).toBe(0);
  });
});

describe("scanDeliverables", () => {
  it("yalnız iş başladıktan sonra değişen ara malzemeyi bulur", () => {
    put("system/deliverables/rapor.pdf");
    put("system/deliverables/rapor-v1.pdf");
    put("system/deliverables/rapor-v2.pdf");
    put("system/deliverables/ekran-referanslar/a.png");
    put("system/deliverables/.gizli/cita.md");
    const dir = join(root, "system", "deliverables");
    const found = scanDeliverables(dir, 0)
      .map((f) => f.path)
      .sort();
    expect(found).toEqual(["ekran-referanslar/a.png", "rapor-v1.pdf"]);
    expect(scanDeliverables(dir, Date.now() + 60_000)).toEqual([]);
  });

  it("klasör yoksa boş", () => {
    expect(scanDeliverables(join(root, "yok"), 0)).toEqual([]);
  });
});

describe("taskDeliverablesDir", () => {
  it("workspace projesi system, diğerleri projects altı", () => {
    expect(taskDeliverablesDir(root, "workspace", null)).toBe(join(root, "system", "deliverables"));
    expect(taskDeliverablesDir(root, "demo", "demo")).toBe(
      join(root, "projects", "demo", "deliverables"),
    );
    expect(taskDeliverablesDir(root, "yok", null)).toBeNull();
    expect(taskDeliverablesDir(root, "../kacis", null)).toBeNull();
    expect(taskDeliverablesDir(root, null, null)).toBeNull();
  });
});

describe("warningText", () => {
  it("bulgu yoksa null, çoksa kısaltır", () => {
    expect(warningText([], "d")).toBeNull();
    const many = Array.from({ length: 12 }, (_, i) => ({
      path: `k/${i}.py`,
      reason: "source/log file",
    }));
    const t = warningText(many, "d")!;
    expect(t).toContain("12 intermediate item(s)");
    expect(t).toContain("and 4 more");
    expect(t).toContain("data\\temp\\<topic>\\");
  });
});

describe("task submit uyarısı", () => {
  const BLOCK = "Done: x · Files: y\nEvidence: test → ok\nSelf-score: 4/5 · Gaps: none";
  const env = (out: string[], err: string[], withRoot = true): Environment => ({
    stateDir: join(root, "state"),
    rol: "calisan1",
    now: () => Date.now(),
    stdin: () => "",
    out: (s) => out.push(s),
    err: (s) => err.push(s),
    root: withRoot ? root : null,
  });
  const assign = (project: string) => {
    mkdirSync(join(root, "state"), { recursive: true });
    assignTask(join(root, "state"), {
      role: "calisan1",
      coordinator: "koordinator",
      project,
      topic: "t",
      repo: null,
      followUp: false,
      time: 1000,
    });
  };

  it("ara malzeme varsa uyarır ama teslimi kaydeder", () => {
    assign("demo");
    put("projects/demo/deliverables/is/kareler/1.png");
    put("projects/demo/deliverables/is/son.pdf");
    const out: string[] = [];
    const err: string[] = [];
    expect(run(["teslim", BLOCK], env(out, err))).toBe(0);
    expect(err.join("\n")).toContain("is/kareler/1.png");
    expect(err.join("\n")).not.toContain("son.pdf");
    expect(out.join("\n")).toContain("SendMessage");
  });

  it("temiz klasörde ve kök yokken sessiz", () => {
    assign("workspace");
    put("system/deliverables/Hub_Raporu.pdf");
    const err: string[] = [];
    expect(run(["teslim", BLOCK], env([], err))).toBe(0);
    expect(err).toEqual([]);
    put("system/deliverables/x/cita.md");
    const err2: string[] = [];
    expect(run(["teslim", BLOCK], env([], err2, false))).toBe(0);
    expect(err2).toEqual([]);
  });
});
