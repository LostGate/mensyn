import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  projectPlaceResolve,
  dataPlaceResolve,
  placeResolve,
} from "../packages/shared/src/yerlesim.mjs";
import { oldToNew, revert, reportText, movePlan, apply } from "./folder-move.mjs";

const folders = [];
afterEach(() => {
  for (const k of folders.splice(0)) rmSync(k, { recursive: true, force: true });
});

const write = (p, text = "x") => {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
};
const git = (cwd, ...a) => execFileSync("git", a, { cwd, stdio: "pipe", windowsHide: true });

/** Eski düzende küçük bir Workspace kökü. */
function oldRoot() {
  const k = mkdtempSync(join(tmpdir(), "klasor-tasi-"));
  folders.push(k);
  const v = join(k, "veri");
  write(join(v, "gecici", "taslak.png"));
  write(join(v, "ekip", "oturumlar.json"), "{}");
  write(join(v, "beyin", "kurallar", "is-turleri", "kod.md"), "# kod");
  write(join(v, "beyin", "kurallar", "ekip", "ortak.md"), "# ortak");
  write(join(v, "beyin", "kimlik", "yonetici-profili.md"), "profil");
  write(join(v, "beyin", ".gitignore"), "# not\n/referanslar\n/projeler/*\n!/projeler/INDEX.md\n");
  write(join(v, "referanslar", "cita", "arayuz.md"), "# çıta");
  write(join(v, "yonetici-profili.md"), "profil");
  write(join(v, "nazik.json"), "{}");
  write(join(v, "workspace.db"), "db");
  write(join(v, "logs", "a.log"), "log");
  write(
    join(v, "kurulum.json"),
    JSON.stringify({ surum: 1, yollar: { kok: k, profil: "yonetici-profili.md" } }, null, 2),
  );
  // Junction: dışarıdan beyin derslerine (Claude hafızası gibi)
  const home = join(k, "ev");
  mkdirSync(join(v, "beyin", "dersler"), { recursive: true });
  write(join(v, "beyin", "dersler", "MEMORY.md"), "# hafıza");
  mkdirSync(join(home, "C--Workspace"), { recursive: true });
  symlinkSync(join(v, "beyin", "dersler"), join(home, "C--Workspace", "memory"), "junction");
  // Sistem deposu (.env) ve bir proje deposu (git dışı teslim)
  const s = join(k, "sistem");
  write(
    join(s, ".env"),
    `WORKSPACE_ROOT=${k}\nDB_PATH=${join(v, "workspace.db")}\nLOG_DIR=${join(v, "logs")}\nPORT=4100\n`,
  );
  git(s, "init", "-q");
  const p = join(k, "projeler", "robot");
  write(join(p, "teslim", "rapor.pdf"), "pdf");
  write(join(p, ".gitignore"), "teslim/\n");
  git(p, "init", "-q");
  // İzli teslim içeren depo: atlanmalı
  const q = join(k, "projeler", "izli");
  write(join(q, "teslim", "izli.pdf"), "pdf");
  git(q, "init", "-q");
  git(q, "add", "teslim/izli.pdf");
  return { k, ev: home };
}

/** Kök altındaki tüm dosyalar ve içerikleri (bağlantılar hedefiyle; .git hariç). */
function tree(k) {
  const out = {};
  const gez = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === ".git") continue;
      const p = join(d, e.name);
      const g = relative(k, p);
      if (lstatSync(p).isSymbolicLink()) out[g] = `-> ${resolve(dirname(p), readlinkSync(p))}`;
      else if (e.isDirectory()) gez(p);
      else out[g] = readFileSync(p, "utf8");
    }
  };
  gez(k);
  return out;
}

describe("klasör taşıma", () => {
  it("kuru plan tam listeyi verir ve diske dokunmaz", () => {
    const { k, ev: home } = oldRoot();
    const before = tree(k);
    const plan = movePlan(k, { ev: home });
    const toMove = plan.tasimalar
      .filter((t) => t.durum === "tasinacak")
      .map((t) => relative(k, t.eski));
    expect(toMove).toEqual(
      expect.arrayContaining([
        join("veri", "gecici"),
        join("veri", "beyin"),
        join("veri", "beyin", "kurallar", "is-turleri"),
        join("veri", "kurulum.json"),
        join("projeler", "robot", "teslim"),
        "veri",
      ]),
    );
    expect(toMove.indexOf(join("veri", "beyin"))).toBeLessThan(toMove.indexOf("veri"));
    const tracked = plan.tasimalar.find(
      (t) => relative(k, t.eski) === join("projeler", "izli", "teslim"),
    );
    expect(tracked?.durum).toBe("atla");
    expect(plan.baglar).toHaveLength(1);
    expect(plan.baglar[0].yeniHedef).toBe(join(k, "data", "knowledge", "lessons"));
    expect(plan.duzenlemeler.map((d) => relative(k, d.dosya))).toEqual([
      join("sistem", ".env"),
      join("data", "setup.json"),
      join("data", "knowledge", ".gitignore"),
    ]);
    expect(reportText(plan)).toContain("## Ertelenenler");
    expect(tree(k)).toEqual(before);
  });

  it("uygular, çözümleyici yeni yerleri bulur; geri alma eski ağacı birebir döndürür", () => {
    const { k, ev: home } = oldRoot();
    const before = tree(k);
    // Taşıma öncesi çözümleyici eski yerleri gösterir
    expect(placeResolve(k, "veri", "gecici")).toBe(join(k, "veri", "gecici"));
    const logPath = apply(movePlan(k, { ev: home }), {
      gunluk: join(k, "gunluk.json"),
      surecDenetimi: false,
    });

    expect(existsSync(join(k, "veri"))).toBe(false);
    expect(placeResolve(k, "veri", "gecici", "taslak.png")).toBe(
      join(k, "data", "temp", "taslak.png"),
    );
    expect(existsSync(placeResolve(k, "veri", "beyin", "kurallar", "is-turleri", "kod.md"))).toBe(
      true,
    );
    expect(placeResolve(k, "veri", "beyin", "kurallar", "is-turleri")).toBe(
      join(k, "data", "knowledge", "rules", "playbooks"),
    );
    expect(dataPlaceResolve(join(k, "data"), "ekip")).toBe(join(k, "data", "team"));
    expect(existsSync(join(k, "data", "throttle.json"))).toBe(true);
    expect(existsSync(join(k, "data", "logs", "a.log"))).toBe(true);
    expect(projectPlaceResolve(join(k, "projeler", "robot"), "teslim", { kok: k })).toBe(
      join(k, "projeler", "robot", "deliverables"),
    );
    expect(existsSync(join(k, "projeler", "izli", "teslim", "izli.pdf"))).toBe(true);
    // İçerikler
    const env = readFileSync(join(k, "sistem", ".env"), "utf8");
    expect(env).toContain(`DB_PATH=${join(k, "data", "workspace.db")}`);
    expect(env).toContain(`LOG_DIR=${join(k, "data", "logs")}`);
    expect(env).toContain(`WORKSPACE_ROOT=${k}`);
    expect(JSON.parse(readFileSync(join(k, "data", "setup.json"), "utf8")).yollar.profil).toBe(
      "owner-profile.md",
    );
    expect(existsSync(join(k, "data", "owner-profile.md"))).toBe(true);
    expect(readFileSync(join(k, "data", "knowledge", ".gitignore"), "utf8")).toBe(
      "# not\n/references\n/projects/*\n!/projects/INDEX.md\n",
    );
    // Junction yeni hedefe
    expect(readFileSync(join(home, "C--Workspace", "memory", "MEMORY.md"), "utf8")).toBe(
      "# hafıza",
    );
    expect(resolve(readlinkSync(join(home, "C--Workspace", "memory")))).toBe(
      join(k, "data", "knowledge", "lessons"),
    );

    revert(logPath, { surecDenetimi: false });
    const later = tree(k);
    delete later["gunluk.json"];
    expect(later).toEqual(before);
    expect(() => revert(logPath, { surecDenetimi: false })).toThrow(/zaten geri/);
  });

  it("çakışmada hiçbir şey taşımaz", () => {
    const { k, ev: home } = oldRoot();
    mkdirSync(join(k, "veri", "temp"));
    const before = tree(k);
    expect(() =>
      apply(movePlan(k, { ev: home }), { gunluk: join(k, "g.json"), surecDenetimi: false }),
    ).toThrow(/Çakışma/);
    const later = tree(k);
    expect(later).toEqual(before);
  });

  it("eskidenYeniye: kök ve depo içi", () => {
    const k = resolve("C:/W");
    expect(oldToNew(join(k, "veri", "beyin", "dersler"), k)).toBe(
      join(k, "data", "knowledge", "lessons"),
    );
    expect(
      oldToNew(join(k, "projeler", "a", "teslim", "x.pdf"), k, [join(k, "projeler", "a")]),
    ).toBe(join(k, "projeler", "a", "deliverables", "x.pdf"));
    expect(oldToNew("D:\\baska\\veri", k)).toBe("D:\\baska\\veri");
  });
});
