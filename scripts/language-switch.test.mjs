// Dil geçişi uçtan uca (#142): küçük bir kopya kökte talimat dalları teslim edilir, klasörler taşınır,
// kimlik dosyaları bağlanır, bekçi konur; geri alma kökü birebir geçiş öncesine döndürür.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { teamPaths, transitionPlan, revert, lastCheck, apply } from "./language-switch.mjs";

const BRANCH = "calisan4/talimat-ceviri";
const git = (cwd, ...a) =>
  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...a],
    {
      cwd,
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  ).trim();
const write = (p, s) => {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, s);
};
const summary = (s) => createHash("sha256").update(s).digest("hex");

const PROFILE_TR = "# Profil\n\nKısa ve net.\n";
const RULE_TR = "# Tasarım\n\nSade.\n";

/** Kopya kök: sistem ve beyin depoları, çeviri dalları worktree'de, beyinde kirli ve izlenmeyen dosyalar. */
function setupRoot(root) {
  const system = join(root, "sistem");
  mkdirSync(system, { recursive: true });
  git(system, "init", "-q", "-b", "main");
  git(system, "config", "core.autocrlf", "false");
  write(join(system, "a.txt"), "a\n");
  git(system, "add", "-A");
  git(system, "commit", "-qm", "Init");
  git(system, "worktree", "add", "-q", "-b", BRANCH, join(root, ".calisma", "calisan4", "sistem"));
  const sw = join(root, ".calisma", "calisan4", "sistem");
  write(join(sw, "b.txt"), "b\n");
  git(sw, "add", "-A");
  git(sw, "commit", "-qm", "Add b");
  write(
    join(system, ".env"),
    `DB_PATH=${join(root, "veri", "workspace.db")}\nGEMINI_API_KEY=gizli-anahtar\n`,
  );
  writeFileSync(join(system, ".git", "info", "exclude"), ".env\n");

  const brain = join(root, "veri", "beyin");
  mkdirSync(brain, { recursive: true });
  git(brain, "init", "-q", "-b", "main");
  git(brain, "config", "core.autocrlf", "false");
  write(join(brain, "kurallar", "ekip", "ortak.md"), "Eski kural.\n");
  write(join(brain, "kurallar", "is-turleri", "kod.md"), "Kod kuralı.\n");
  write(join(brain, "kimlik", "yonetici-profili.md"), PROFILE_TR);
  write(join(brain, "kimlik", "tasarim-kurallari.md"), RULE_TR);
  write(join(brain, "dersler", "MEMORY.md"), "- ders\n");
  write(join(brain, "BEYIN-NASIL.md"), "Beyin.\n");
  // Gerçek beyinde olduğu gibi referanslar yok sayılır (bağlantı); 7. adım onu git add'e vermemeli.
  write(join(brain, ".gitignore"), "/referanslar\n");
  write(join(brain, "referanslar", "ornek.md"), "yok sayılan\n");
  git(brain, "add", "-A");
  git(brain, "commit", "-qm", "Init");
  const bw = join(root, ".calisma", "calisan4", "beyin");
  git(brain, "worktree", "add", "-q", "-b", BRANCH, bw);
  // Çeviriden önce canlı kural düzenlemesi kaydedilir, sonra çeviri (iş türü dosyası yeni adla).
  write(join(bw, "kurallar", "ekip", "ortak.md"), "Canlı düzenleme.\n");
  git(bw, "commit", "-qam", "Record live edit");
  write(join(bw, "kurallar", "ekip", "ortak.md"), "Run `work land` when done.\n");
  git(bw, "mv", "kurallar/is-turleri/kod.md", "kurallar/is-turleri/code.md");
  write(join(bw, "kurallar", "is-turleri", "code.md"), "Code rule.\n");
  write(join(bw, "kimlik", "yonetici-profili.md"), "# Profile\n\nShort and clear.\n");
  write(join(bw, "kimlik", "tasarim-kurallari.md"), "# Design\n\nPlain.\n");
  write(join(bw, "BEYIN-NASIL.md"), "Knowledge.\n");
  git(bw, "add", "-A");
  git(bw, "commit", "-qm", "Translate");
  // Ana checkout: dalda bulunan canlı düzenleme, kaydedilecek ders, izlenmeyen yeni ders.
  write(join(brain, "kurallar", "ekip", "ortak.md"), "Canlı düzenleme.\n");
  write(join(brain, "dersler", "MEMORY.md"), "- ders\n- yeni ders\n");
  write(join(brain, "dersler", "yeni.md"), "izlenmeyen\n");

  write(join(root, "veri", "yonetici-profili.md"), PROFILE_TR);
  write(join(root, "veri", "tasarim-kurallari.md"), RULE_TR);
  write(join(root, "veri", "gecici", "x", "not.txt"), "taslak\n");
  mkdirSync(join(root, "ev"), { recursive: true });
  return { sistem: system, beyin: brain };
}

const IDENTITY_TEST = [
  {
    beyin: ["veri", "beyin", "kimlik", "yonetici-profili.md"],
    veri: ["veri", "yonetici-profili.md"],
    kaynak: summary(PROFILE_TR),
  },
  {
    beyin: ["veri", "beyin", "kimlik", "tasarim-kurallari.md"],
    veri: ["veri", "tasarim-kurallari.md"],
    kaynak: summary(RULE_TR),
  },
];

/** Kökün durumu: dosyalar ve içerikleri (git iç klasörü, worktree'ler, günlükler hariç) + HEAD ve durum. */
function status(root) {
  const out = [];
  const gez = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const r = relative(root, p).split("\\").join("/");
      if (
        e.name === ".git" ||
        r === ".calisma" ||
        r === "ev" ||
        /^dil-gecisi-|^klasor-tasima-/.test(r)
      )
        continue;
      if (e.isDirectory()) gez(p);
      else out.push(`${r} ${summary(readFileSync(p))}`);
    }
  };
  gez(root);
  for (const r of ["sistem", "veri/beyin"])
    out.push(
      `HEAD ${r} ${git(join(root, r), "rev-parse", "HEAD")} ${git(join(root, r), "status", "--porcelain")}`,
    );
  return out.sort();
}

let root;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "dil-gecisi-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("dil geçişi", () => {
  it("uygular ve geri alır: yeni düzen, bağlı kimlik, bekçi; geri alma birebir", () => {
    setupRoot(root);
    const before = status(root);
    const branches = () =>
      ["sistem", "beyin"].map((d) =>
        git(join(root, ".calisma", "calisan4", d), "rev-parse", "HEAD"),
      );
    const branchesBefore = branches();
    const o = { kok: root, ev: join(root, "ev"), kimlik: IDENTITY_TEST };
    const p = transitionPlan(o);
    expect(p.hatalar).toEqual([]);
    expect(p.geriYukle).toEqual(["kurallar/ekip/ortak.md"]);
    expect(p.kaydet).toEqual(["dersler/MEMORY.md"]);
    expect(p.beyinYoksay).toEqual(["referanslar"]);

    const logPath = apply(p, { kontrolYok: true, sessiz: true, ev: o.ev });
    const kb = join(root, "data", "knowledge");
    expect(readFileSync(join(kb, "rules", "ekip", "ortak.md"), "utf8")).toContain("work land");
    expect(readFileSync(join(kb, "rules", "playbooks", "code.md"), "utf8")).toBe("Code rule.\n");
    expect(readFileSync(join(root, "data", "owner-profile.md"), "utf8")).toContain(
      "Short and clear",
    );
    const a = statSync(join(root, "data", "owner-profile.md"), { bigint: true });
    const b = statSync(join(kb, "identity", "owner-profile.md"), { bigint: true });
    expect(a.ino).toBe(b.ino);
    expect(statSync(join(root, "veri")).isFile()).toBe(true);
    expect(() => write(join(root, "veri", "gecici", "y.txt"), "x")).toThrow();
    expect(readFileSync(join(root, "sistem", ".env"), "utf8")).toContain(
      join(root, "data", "workspace.db"),
    );
    expect(git(kb, "log", "-1", "--format=%s")).toBe("Rename knowledge folders to English");
    // Taşınan yeni adlar commit'te; yeni ders (izlenmeyen) ders klasörüyle taşındı.
    expect(git(kb, "status", "--porcelain")).toBe("");
    expect(git(join(root, "sistem"), "log", "-1", "--format=%s")).toBe("Add b");
    expect(lastCheck(root, IDENTITY_TEST)).toEqual([]);

    expect(readFileSync(join(kb, ".gitignore"), "utf8")).toBe("/references\n");
    expect(readFileSync(join(kb, "references", "ornek.md"), "utf8")).toBe("yok sayılan\n");

    const logs = [];
    revert(logPath, { log: (s) => logs.push(s) });
    expect(logs.join("\n")).not.toContain("gizli-anahtar"); // .env içeriği günlüğe basılmaz
    expect(status(root)).toEqual(before);
    expect(branches()).toEqual(branchesBefore); // teslimin yeniden kurduğu dallar da eski ucunda
  }, 120_000);

  it("çeviriden sonra değişen kural ya da profil geçişi durdurur", () => {
    const { beyin: brain } = setupRoot(root);
    write(join(brain, "kurallar", "ekip", "ortak.md"), "Bugün eklenen kural.\n");
    write(join(root, "veri", "yonetici-profili.md"), `${PROFILE_TR}- yeni satır\n`);
    const p = transitionPlan({ kok: root, ev: join(root, "ev"), kimlik: IDENTITY_TEST });
    expect(p.hatalar.join("\n")).toMatch(/kurallar\/ekip\/ortak\.md çeviriden sonra değişmiş/);
    expect(p.hatalar.join("\n")).toMatch(/yonetici-profili\.md çeviriden sonra değişmiş/);
    expect(() => apply(p, { kontrolYok: true, sessiz: true })).toThrow(/Ön denetim temiz değil/);
  }, 60_000);
});

describe("ekipYollari", () => {
  it("teslim ortamına kökteki sistem/.env yollarını verir (düz PowerShell'den koşu)", () => {
    const root = mkdtempSync(join(tmpdir(), "dil-gecisi-env-"));
    try {
      expect(teamPaths(root)).toEqual({});
      write(
        join(root, "sistem", ".env"),
        [
          "WORKSPACE_ROOT=C:\\W",
          "DB_PATH=C:\\W\\veri\\workspace.db",
          'WORKTREE_DIR="C:\\W\\veri\\worktrees"',
          "LOG_DIR=C:\\W\\veri\\logs",
          "GEMINI_API_KEY=gizli",
          "",
        ].join("\r\n"),
      );
      expect(teamPaths(root)).toEqual({
        DB_PATH: "C:\\W\\veri\\workspace.db",
        WORKTREE_DIR: "C:\\W\\veri\\worktrees",
        LOG_DIR: "C:\\W\\veri\\logs",
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
