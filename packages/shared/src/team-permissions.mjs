// Ekip terminallerinin hazır izinleri (rol ayarı `permissions.allow`). İzin kipi "default" iken bile güvenli
// işler sorulmaz: kök içinde okuma/arama/düzenleme, testler, yerel git (status/diff/log/add/commit) ve ekip
// araçları (work, task, throttle ile test/derleme…). Silme, push, paket kurma, dış ağ, MCP ve geri kalan her şey
// sorulur. Çekirdek kilidinin deny kuralları (core-lock) her zaman önce gelir.
import { resolve } from "node:path";

/** Windows yolu Claude Code izin kuralı biçiminde: C:\Mensyn → //c/Mensyn. @param {string} p */
export function rulePath(p) {
  const r = resolve(p).replace(/\\/g, "/").replace(/\/+$/, "");
  const m = /^([a-zA-Z]):(\/.*)?$/.exec(r);
  return m ? `//${m[1].toLowerCase()}${m[2] ?? ""}` : `/${r}`;
}

// Önek kuralları: `git status` hem `git status` hem `git status --short` ile eşleşir.
const COMMANDS = [
  // yerel git: okuma ve commit (push, reset, checkout, rebase, clean, stash sorulur)
  "git status",
  "git diff",
  "git log",
  "git show",
  "git add",
  "git commit",
  "git rev-parse",
  "git ls-files",
  "git grep",
  "git blame",
  "git branch --show-current",
  "git merge-base",
  // ekip araçları (land yerel birleştirir, push yok)
  "work",
  "task",
  "approval",
  "todo",
  "roadmap",
  "knowledge",
  "reference",
  "team",
  "queue",
  // testler ve denetimler; ağır olanlar throttle sırasıyla
  "npm test",
  "npm run test",
  "npm run lint",
  "npm run typecheck",
  "npx vitest",
  "npx tsc --noEmit",
  "npx eslint",
  "npx prettier --check",
  "throttle jobs",
  "throttle run -- npm test",
  "throttle run -- npm run test",
  "throttle run -- npm run build",
  "throttle run -- npm run lint",
  "throttle run -- npm run typecheck",
  "throttle run -- npx vitest",
  "throttle run -- npx tsc",
  "throttle run -- npx playwright test",
];

// PowerShell aracında okuma komutları (Bash'te ls/cat/grep zaten salt okunur sayılır)
const POWERSHELL_READS = [
  "Get-Content",
  "Get-ChildItem",
  "Select-String",
  "Test-Path",
  "Get-Location",
  "Resolve-Path",
];

/**
 * Ekip rolü ayarının `permissions.allow` listesi.
 * @param {string} root Mensyn kökü (çalışma klasörleri onun altında)
 * @returns {string[]}
 */
export function teamAllowRules(root) {
  const dir = rulePath(root);
  return [
    `Read(${dir}/**)`,
    `Edit(${dir}/**)`,
    ...COMMANDS.map((c) => `Bash(${c}:*)`),
    ...COMMANDS.map((c) => `PowerShell(${c}:*)`),
    ...POWERSHELL_READS.map((c) => `PowerShell(${c}:*)`),
  ];
}
