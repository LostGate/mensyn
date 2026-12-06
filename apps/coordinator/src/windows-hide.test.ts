import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Her çocuk süreç çağrısı penceresiz olmalı (windowsHide: true).
// 2026-10-09: konsolsuz (detached) başlayan bir işçinin windowsHide'sız açtığı her konsol programı
// Ali'nin ekranında yeni bir konsol penceresi açtı. Konsolu olmayan süreçten (koordinatör
// servisleri, startSeparate hedefleri, Video Projesi işçisi) başlatılan konsol programı yeni konsol alır.

const ROOT = join(import.meta.dirname, "..", "..", "..");
const NAMES = ["spawn", "spawnSync", "execFile", "execFileSync", "exec", "execSync", "fork"];
// RegExp'in .exec'i ile karışmasın: üye çağrısı (x.spawn) yalnız child_process nesnesinde sayılır.
const MEMBER_OBJ = String.raw`(?:child_process(?:_1)?|childProcess|cp|require\(\s*["'](?:node:)?child_process["']\s*\))`;
// 2026-10-19: `const run = promisify(execFile)` takma adı taramadan kaçtı (backup.ts).
const ALIAS =
  /(?:const|let|var)\s+(\w+)\s*=\s*(?:util\.)?promisify\(\s*(?:\w+\.)?(\w+)\s*\)|\b(\w+)\s+as\s+(\w+)/g;

function callPattern(src: string): RegExp {
  const names = new Set(NAMES);
  for (const m of src.matchAll(ALIAS)) {
    const [from, to] = m[1] ? [m[2], m[1]] : [m[3], m[4]];
    if (NAMES.includes(from!)) names.add(to!);
  }
  const list = [...names].join("|");
  return new RegExp(String.raw`(?:(?<![.\w])|(?<=${MEMBER_OBJ}\s*\.\s*))(${list})\s*\(`, "g");
}

function callText(src: string, open: number): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "(") depth++;
    else if (c === ")" && --depth === 0) return src.slice(open, i + 1);
  }
  return src.slice(open);
}

export function findUnhidden(src: string): string[] {
  const bad: string[] = [];
  for (const m of src.matchAll(callPattern(src))) {
    const text = callText(src, m.index + m[0].length - 1);
    // "pencere-acik:" açıklamalı çağrı bilerek görünür pencere açar (ör. Gezgin).
    if (!/windowsHide\s*:\s*true|pencere-acik:/.test(text))
      bad.push(`${m[1]}${text.slice(0, 80).replace(/\s+/g, " ")}`);
  }
  return bad;
}

function sources(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (f === "node_modules" || f.startsWith(".")) continue;
    if (statSync(p).isDirectory()) out.push(...sources(p, exts));
    else if (exts.some((e) => f.endsWith(e))) out.push(p);
  }
  return out;
}

const JS = [".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs"];

describe("penceresiz çocuk süreçler", () => {
  it("tarayıcı windowsHide'sız çağrıyı bulur, RegExp exec'i saymaz", () => {
    expect(findUnhidden('spawnSync("git", ["log"], { cwd });')).toHaveLength(1);
    expect(findUnhidden('spawnSync("git", [")"], { cwd, windowsHide: true });')).toHaveLength(0);
    expect(findUnhidden("while ((m = re.exec(s))) {}")).toHaveLength(0);
    expect(findUnhidden('const proc = pty.spawn("claude", [], {});')).toHaveLength(0);
  });

  it("tarayıcı takma adları ve child_process üye çağrılarını da yakalar", () => {
    const alias = 'const run = promisify(execFile);\nawait run("git", ["log"], { cwd });';
    expect(findUnhidden(alias)).toHaveLength(1);
    expect(
      findUnhidden('import { spawn as s } from "node:child_process";\ns("x", []);'),
    ).toHaveLength(1);
    expect(findUnhidden('cp.fork("a.js", []);')).toHaveLength(1);
    expect(findUnhidden("child_process_1.fork(p, [pid]);")).toHaveLength(1);
    expect(findUnhidden('require("child_process").spawn(process.execPath, []);')).toHaveLength(1);
    expect(findUnhidden('cp.exec("dir", { windowsHide: true });')).toHaveLength(0);
  });

  it("depodaki tüm kaynak ve test dosyalarındaki çağrılar windowsHide: true", () => {
    // Testler de dahil: teslim testleri konsolsuz bir süreçten koşulursa her çağrı pencere açar.
    const files = [
      ...sources(join(ROOT, "apps", "coordinator"), JS),
      ...sources(join(ROOT, "packages"), JS),
      ...sources(join(ROOT, "scripts"), JS),
      ...sources(join(ROOT, "apps", "web", "src"), JS),
      ...sources(join(ROOT, "apps", "desktop"), JS),
    ];
    // Bu dosya örnek çağrılar içerir.
    const bad = files
      .filter((f) => !f.endsWith("windows-hide.test.ts"))
      .flatMap((f) =>
        findUnhidden(readFileSync(f, "utf8")).map((b) => `${relative(ROOT, f)}: ${b}`),
      );
    expect(bad).toEqual([]);
  });

  it("windowsHide'sız fork eden üçüncü parti kodu yükleyen modül pencereleri gizler", () => {
    // node-pty kapatırken conpty_console_list_agent'ı windowsHide'sız fork ediyor (2026-10-19).
    const files = [
      ...sources(join(ROOT, "apps"), [".ts", ".mts"]),
      ...sources(join(ROOT, "packages"), [".ts", ".mts", ".mjs"]),
    ].filter((f) => !/\.test\.[a-z]+$/.test(f));
    const users = files.filter((f) => /from\s+["']node-pty["']/.test(readFileSync(f, "utf8")));
    expect(users.length).toBeGreaterThan(0);
    for (const f of users)
      expect(readFileSync(f, "utf8"), relative(ROOT, f)).toMatch(/^hideWindows\(\);/m);
    expect(readFileSync(join(ROOT, "apps", "coordinator", "src", "index.ts"), "utf8")).toMatch(
      /^hideWindows\(\);/m,
    );
  });
});
