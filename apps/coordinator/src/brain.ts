// Taşınabilir beyin (2026-10-20): <kök>\veri\beyin — kimlik, kurallar, dersler, projeler, referanslar.
// Kurallar ve dersler gerçek dosya olarak beyinde durur (git'li, başka makineye kopyalanır); eski yerler
// bağlantıyla çalışmaya devam eder: profil sabit bağlantı (aynı dosya), Claude hafıza klasörü junction.
// Proje hafızaları ve referanslar kendi yerinde kalır; beyinde junction + dizin (git'e girmez).
import { keyedResolve, memoryPath, placeResolve } from "@workspace/shared/yerlesim";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { profileFile, teamPaths } from "@workspace/shared";
import { seedSync } from "./seed-sync";

export interface BrainPaths {
  beyin: string;
  /** Profil ve tasarım kuralları: beyin kopyası ↔ veri\ kopyası aynı dosya. */
  kimlik: { beyin: string; eski: string }[];
  /** Depodaki istem tohumu (team\, playbooks\). */
  seed: string;
  /** Claude Code'un otomatik hafıza klasörü (bu kök için). */
  claudeMemory: string;
  projeler: string;
  referanslar: string;
  /** Beyinde bağlantı olması gereken yerden çıkan gerçek klasörler buraya taşınır (veri\yedek). */
  yedek: string;
}

/** Claude Code proje klasörü adı: harf/rakam dışı her karakter `-` (D:\Ekip → D--Ekip). */
export function claudeProjectName(root: string): string {
  return root.replace(/[\\/]+$/, "").replace(/[^A-Za-z0-9]/g, "-");
}

export function brainPaths(root: string, repoRoot: string, home: string = homedir()): BrainPaths {
  const p = teamPaths(root);
  return {
    beyin: p.brain,
    kimlik: [profileFile(), "tasarim-kurallari.md"].map((f) => ({
      beyin: keyedResolve(p.brain, "veri/beyin", "kimlik", f),
      eski: placeResolve(root, "veri", f),
    })),
    seed: resolve(repoRoot, "packages", "prompts"),
    claudeMemory: join(home, ".claude", "projects", claudeProjectName(root), "memory"),
    projeler: placeResolve(root, "projeler"),
    referanslar: p.references,
    yedek: placeResolve(root, "veri", "yedek"),
  };
}

const sameFile = (a: string, b: string): boolean => {
  const x = statSync(a, { bigint: true });
  const y = statSync(b, { bigint: true });
  return x.ino === y.ino && x.dev === y.dev;
};

const isConnection = (p: string): boolean => {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};

const sameContent = (a: string, b: string): boolean => readFileSync(a).equals(readFileSync(b));

/** `old` yerine `brain` dosyasına sabit bağlantı; içerik aynı olduğu için hiçbir şey kaybolmaz. */
function relink(brain: string, old: string): void {
  const aside = `${old}.relink-${Date.now()}`;
  renameSync(old, aside);
  try {
    linkSync(brain, old);
  } catch (e) {
    renameSync(aside, old);
    throw e;
  }
  unlinkSync(aside);
}

const isFolder = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/**
 * Beyindeki proje bağlantı yerinde junction olmayan klasörler (2026-12-05): bağlantıları izleyen bir kopya
 * (ör. makine taşıma) junction'ı içeriğin eski bir anlık görüntüsüne çevirir; `beyin kur` orada durur.
 */
function staleFolders(projects: string): string[] {
  if (!existsSync(projects)) return [];
  return readdirSync(projects)
    .map((n) => join(projects, n))
    .filter((p) => !isConnection(p) && isFolder(p));
}

/** Klasör bağlantısı (Windows'ta junction: yönetici izni istemez). Varsa ve doğru yeri gösteriyorsa dokunmaz. */
function bindFolder(bag: string, target: string): "yeni" | "var" {
  if (isConnection(bag)) {
    if (resolve(readlinkSync(bag)).toLowerCase() === resolve(target).toLowerCase()) return "var";
    throw new Error(`${bag} points elsewhere (${readlinkSync(bag)}); check it by hand.`);
  }
  if (existsSync(bag)) throw new Error(`${bag} is a real folder; the link could not be created.`);
  symlinkSync(target, bag, "junction");
  return "yeni";
}

const GITIGNORE = `# Links to things that live elsewhere (beyin kur recreates them)
/referanslar
/projeler/*
!/projeler/INDEX.md
`;

/**
 * Beyni kurar ya da onarır; tekrar çalıştırmak güvenli. Hiçbir orijinal silinmez: Claude hafıza klasörü
 * beyne kopyalanır, eskisi `memory.yedek-<tarih>` adıyla kalır ve yerine junction gelir.
 */
export function setupBrain(y: BrainPaths, opts: { refreshRules?: boolean } = {}): string[] {
  const report: string[] = [];
  // Beyin içi adlar eski/yeni düzende (kimlik → identity …): diskte hangisi varsa.
  const inner = (...p: string[]) => keyedResolve(y.beyin, "veri/beyin", ...p);
  mkdirSync(inner("kimlik"), { recursive: true });
  mkdirSync(inner("projeler"), { recursive: true });

  // Kimlik: aynı dosyaya iki ad (sabit bağlantı). Sistem eski yola ekler, beyin aynı içeriği görür.
  for (const { beyin: brain, eski: old } of y.kimlik) {
    if (existsSync(brain) && existsSync(old)) {
      if (sameFile(brain, old)) report.push(`identity: ${brain} linked`);
      else if (sameContent(brain, old)) {
        // Bağlantı kopmuş ama içerik aynı (elle eşitlenmiş): yeniden bağlamak güvenli.
        relink(brain, old);
        report.push(`identity: ${old} relinked to ${brain} (same content)`);
      } else report.push(`WARNING: ${brain} and ${old} are separate files; merge them by hand`);
    } else if (existsSync(old)) {
      linkSync(old, brain);
      report.push(`identity: ${old} → linked into the brain`);
    } else if (existsSync(brain)) {
      linkSync(brain, old);
      report.push(`identity: ${old} created from the brain`);
    }
  }

  // Kurallar: beyin tek kaynak; yoksa (ya da istenirse) depodaki tohumdan kopyalanır.
  const rules = inner("kurallar");
  if (
    !opts.refreshRules &&
    !existsSync(keyedResolve(rules, "veri/beyin/kurallar", "ekip", "ortak.md"))
  ) {
    // İlk kurulum: eksik dosyalar kopyalanır ve özetleri yazılır (kullanıcı modunda sonraki çekirdek
    // sürümleri değiştirilmemiş kopyaları yükseltebilsin; seed-sync.ts).
    const r = seedSync(y.seed, rules, { onlyMissing: true });
    report.push(`rules: ${r.copied.length} files copied from the repo (${y.seed})`);
  } else if (opts.refreshRules) {
    // Tohum yeni adlı (team, playbooks); bilgi deposunda hangi ad varsa oraya (yoksa yeni ad) kopyalanır.
    for (const d of ["ekip", "is-turleri"])
      cpSync(
        keyedResolve(y.seed, "veri/beyin/kurallar", d),
        keyedResolve(rules, "veri/beyin/kurallar", d),
        {
          recursive: true,
        },
      );
    report.push(`rules: copied from the repo (${y.seed})`);
  }

  // Dersler: Claude Code hafızası beyinde; eski yol junction.
  const lessons = inner("dersler");
  if (!isConnection(y.claudeMemory)) {
    if (existsSync(y.claudeMemory)) {
      if (!existsSync(lessons)) cpSync(y.claudeMemory, lessons, { recursive: true });
      const backup = `${y.claudeMemory}.yedek-${new Date().toISOString().slice(0, 10)}`;
      renameSync(y.claudeMemory, existsSync(backup) ? `${backup}-${Date.now()}` : backup);
      report.push(
        `lessons: Claude memory moved into the brain, the old one is kept as a backup (${backup})`,
      );
    } else {
      mkdirSync(join(y.claudeMemory, ".."), { recursive: true });
    }
  }
  mkdirSync(lessons, { recursive: true });
  if (bindFolder(y.claudeMemory, lessons) === "yeni")
    report.push(`lessons: ${y.claudeMemory} → brain`);

  // Projeler: her deponun hafıza klasörüne (.memory) junction + dizin.
  const lines = [
    "# Project memories",
    "",
    "Each project's memory lives in its own repo (`<repo>\\.memory\\`); the folders here link to it.",
    "",
  ];
  // Bağlantı yerine duran gerçek klasörler silinmez, yedeğe taşınır; ölü bağlantılar (hedefi yok) kaldırılır.
  let backup = "";
  const moveAside = (p: string, label: string) => {
    if (!backup) {
      const b = join(y.yedek, `brain-links-${new Date().toISOString().slice(0, 10)}`);
      backup = existsSync(b) ? `${b}-${Date.now()}` : b;
      mkdirSync(backup, { recursive: true });
    }
    const to = join(backup, label);
    mkdirSync(join(to, ".."), { recursive: true });
    renameSync(p, to);
    report.push(`${label} was a real folder, not a link; moved to ${to}`);
  };
  const brainProjects = inner("projeler");
  for (const p of staleFolders(brainProjects)) moveAside(p, join("projects", basename(p)));
  for (const n of readdirSync(brainProjects)) {
    const p = join(brainProjects, n);
    if (isConnection(p) && !existsSync(p)) {
      rmSync(p); // yalnız bağlantı; hedefe dokunmaz
      report.push(`projects: ${n} link removed (its target is gone)`);
    }
  }
  const projects = existsSync(y.projeler) ? readdirSync(y.projeler).sort() : [];
  for (const name of projects) {
    const memory = memoryPath(join(y.projeler, name));
    if (!existsSync(memory)) continue;
    bindFolder(join(brainProjects, name), memory);
    const files = readdirSync(memory).filter((f) => f.endsWith(".md"));
    lines.push(`- **${name}** — \`${memory}\` (${files.join(", ")})`);
  }
  writeFileSync(join(brainProjects, "INDEX.md"), `${lines.join("\n")}\n`);

  if (existsSync(y.referanslar)) {
    const references = inner("referanslar");
    if (!isConnection(references) && isFolder(references)) moveAside(references, "references");
    bindFolder(references, y.referanslar);
  }
  if (!existsSync(join(y.beyin, ".gitignore")))
    writeFileSync(join(y.beyin, ".gitignore"), GITIGNORE);
  if (!existsSync(join(y.beyin, ".git"))) {
    git(y.beyin, "init", "-q", "-b", "main");
    // Satır sonları olduğu gibi kalsın (sabit bağlantılı profil git tarafından yeniden yazılmasın).
    git(y.beyin, "config", "core.autocrlf", "false");
    report.push("git: repo initialized");
  }
  return report;
}

export function git(dir: string, ...args: string[]): string {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", windowsHide: true }).trim();
}

/** Değişiklik varsa beyni commit'ler; commit yoksa boş döner. */
export function saveBrain(brain: string, message: string): string {
  git(brain, "add", "-A");
  if (!git(brain, "status", "--porcelain")) return "";
  git(brain, "commit", "-q", "-m", message);
  return git(brain, "log", "-1", "--format=%h %s");
}

/** Kaydedilmemiş değişiklik bu kadar günden eskiyse `beyin durum` uyarır. */
export const RECORD_DELAY_DAY = 3;

/**
 * Beynin kendiliğinden fark edilmeyen bozuklukları (2026-11-30): profil sabit bağlantısı kopmuş (iki ayrı
 * dosya ya da biri yok) ve N günden eski kaydedilmemiş değişiklik. Boş dizi = sağlıklı.
 */
export function brainHealth(
  y: BrainPaths,
  now: number = Date.now(),
  day = RECORD_DELAY_DAY,
): string[] {
  const warning: string[] = [];
  for (const { beyin: brain, eski: old } of y.kimlik) {
    const a = existsSync(brain);
    const b = existsSync(old);
    if (a && b && !sameFile(brain, old))
      warning.push(
        `${old} and ${brain} are separate files (hard link broken); merge them by hand (same content is relinked by beyin kur)`,
      );
    else if (a !== b) warning.push(`${a ? old : brain} is missing; run beyin kur`);
  }
  const references = keyedResolve(y.beyin, "veri/beyin", "referanslar");
  const stale = staleFolders(keyedResolve(y.beyin, "veri/beyin", "projeler"));
  if (existsSync(y.referanslar) && !isConnection(references) && isFolder(references))
    stale.push(references);
  for (const p of stale)
    warning.push(
      `${p} is a real folder, not a link (stale copy); run beyin kur (it moves it to ${y.yedek})`,
    );
  if (existsSync(join(y.beyin, ".git"))) {
    const changed = git(y.beyin, "status", "--porcelain", "-z")
      .split("\0")
      .filter(Boolean)
      .map((s) => s.slice(3));
    let oldest = now;
    for (const f of changed) {
      try {
        oldest = Math.min(oldest, statSync(join(y.beyin, f)).mtimeMs);
      } catch {
        // silinmiş dosya: zamanı yok
      }
    }
    const age = Math.floor((now - oldest) / 86_400_000);
    if (changed.length && age >= day)
      warning.push(
        `unsaved changes for ${age} days in ${changed.length} file(s); run beyin kaydet`,
      );
  }
  return warning;
}
