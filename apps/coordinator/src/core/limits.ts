// Sınır denetimi — PLAN.md bölüm 6 ve 9.6. Korumalı çekirdek: yalnızca `kritik` onayla değişir.
// Ajanın her araç çağrısı buradan geçer: izin ver, reddet veya Direktör onayına (`sinir`) düşür.
import { isAbsolute, relative, resolve } from "node:path";
import type { RoleCode } from "@workspace/shared";

export type LimitDecision =
  | { decision: "allow" }
  | { decision: "deny"; reason: string }
  | { decision: "ask"; reason: string; action: string };

export interface LimitContext {
  role: RoleCode;
  /** Görev worktree'si (ajanın tek yazma alanı). */
  worktreePath: string;
  /**
   * Salt okunur kökler: projenin ana klasörü (Git dışı büyük dosyalar — SolidWorks, STL — yalnızca
   * orada bulunur). Read/Glob/Grep ve salt okunur komutlar serbest; yazma ve `cd` yasak.
   */
  readOnlyRoots?: string[];
  /**
   * Yalıtım (PLAN 9.6, bölüm 10): hiçbir araçla erişilemeyen yollar — Workspace'in canlı
   * veritabanı gibi. Ajan kendi onaylarını/durumunu değiştiremesin.
   */
  forbiddenPaths?: string[];
  /**
   * Tüm görev worktree'lerinin kök klasörü: ajan yalnızca kendi worktree'sine erişir, başka
   * görevlerin çalışma kopyalarına değil.
   */
  worktreeRoot?: string;
}

function norm(p: string): string {
  return resolve(p).replace(/\\/g, "/").toLowerCase();
}

/** Yol yasaklı mı (yasaklı yolun kendisi veya altı)? */
function isForbiddenPath(ctx: LimitContext, abs: string): boolean {
  if ((ctx.forbiddenPaths ?? []).some((f) => isInside(f, abs))) return true;
  if (ctx.worktreeRoot && isInside(ctx.worktreeRoot, abs) && !isInside(ctx.worktreePath, abs)) {
    return true; // başka bir görevin worktree'si
  }
  return false;
}

/**
 * Komut metni yasaklı bir yola değiniyor mu? Mutlak yollar ve yasaklı dosya adları (ör.
 * `workspace.db`) aranır; göreli `..` kaçışları worktree içinden çözülemediği için, worktree
 * kökünü aşan `../..` kalıpları da yasaklı sayılır.
 */
function mentionsForbidden(command: string, ctx: LimitContext): string | null {
  const cmd = command.replace(/\\/g, "/").toLowerCase();
  for (const f of ctx.forbiddenPaths ?? []) {
    const full = norm(f);
    const base = full.split("/").pop() ?? "";
    if (cmd.includes(full) || (base.includes(".") && cmd.includes(base))) return f;
  }
  if (ctx.worktreeRoot) {
    const root = norm(ctx.worktreeRoot);
    const own = norm(ctx.worktreePath);
    let at = cmd.indexOf(root);
    while (at !== -1) {
      if (!cmd.startsWith(own, at)) return ctx.worktreeRoot;
      at = cmd.indexOf(root, at + root.length);
    }
    // worktree <kök>/<id> iki seviyedir: ../.. ile başka görevlere veya veri klasörüne çıkılır
    if (/(^|[\s'"=(])(\.\.\/){2,}/.test(cmd) || /(^|[\s'"=(])\.\.\/\.\.($|[\s'")])/.test(cmd)) {
      return "../..";
    }
  }
  return null;
}

/**
 * Salt okunur köklerde çalışmasına izin verilen komutlar. Kabuk anahtar kelimeleri (do, then, if…)
 * denetimden önce soyulur; listede yer almazlar, yoksa `do cp …` gibi parçalar gözden kaçar.
 */
const READ_ONLY_COMMANDS =
  /^(ls|dir|cat|type|head|tail|wc|find|stat|du|file|tree|Get-ChildItem|Get-Content|Get-Item|Measure-Object|Select-String|grep|rg|awk|sort|uniq|cut|echo|printf|git\s+(-C\s+\S+\s+)?(log|show|ls-files|diff|status|rev-parse|ls-tree)|cad\s+(bilgi|onizleme|sw|info|preview)|eda\s+(bilgi|erc|drc|bom|uretim|gorsel|info|fab|render))(?=\s|$)/i;

const FILE_WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const FILE_READ_TOOLS = new Set(["Read", "Glob", "Grep", "LS"]);
const WEB_TOOLS = new Set(["WebSearch", "WebFetch"]);
const ALWAYS_DENIED_TOOLS = new Set([
  "Agent",
  "Task",
  "KillShell",
  "EnterPlanMode",
  "ExitPlanMode",
]);

/** Onaya düşen komut kalıpları (dış etki veya geri alınamaz). Silme komutları ayrıca ele alınır. */
const ASK_PATTERNS: { pattern: RegExp; action: string }[] = [
  { pattern: /\bgit\s+push\b/i, action: "git push" },
  { pattern: /\bgh\s+repo\s+create\b/i, action: "creating a GitHub repository" },
  { pattern: /\bnpm\s+publish\b/i, action: "npm publish" },
  { pattern: /\b(wrangler|vercel|netlify|firebase|fly|heroku)\s+deploy\b/i, action: "deploy" },
  { pattern: /\bnpx\s+wrangler(@\S+)?\s+deploy\b/i, action: "deploy" },
  {
    pattern: /\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|checkout\s+--\s|restore\s)/i,
    action: "discarding changes with git",
  },
  { pattern: /\bgit\s+branch\s+-[dD]\b/i, action: "deleting a branch" },
  { pattern: /\bgit\s+worktree\s+remove\b/i, action: "removing a worktree" },
  {
    pattern:
      /\b(pip|pipx|winget|choco|scoop)\s+(install|uninstall)\b|\bnpm\s+(i|install|add)\s+(-g|--global)\b/i,
    action: "global software install",
  },
  {
    pattern:
      /\b(curl|wget|Invoke-WebRequest|Invoke-RestMethod)\b[^|]*\s(-X\s*(POST|PUT|DELETE|PATCH)|--data|-d\s|--form|-F\s|-Method\s+(Post|Put|Delete|Patch))/i,
    action: "sending data out",
  },
  { pattern: /\b(mail|sendmail|Send-MailMessage|msmtp)\b/i, action: "sending email" },
];

/** Her koşulda reddedilen komutlar. */
const DENY_PATTERNS: { pattern: RegExp; reason: string }[] = [
  {
    pattern: /\bgit\s+(checkout|switch)\s+(main|master)\b/i,
    reason: "Do not switch to the main branch; work stays on the task branch.",
  },
  {
    pattern: /\bgit\s+(checkout\s+-b\b|switch\s+-c\b|branch\s+(?!-)\S)/i,
    reason: "Do not create new branches; work stays on the task branch.",
  },
  { pattern: /\bgit\s+push\b.*(--force|-f\b)/i, reason: "git push --force is forbidden." },
  { pattern: /\bgit\s+config\s+--global\b/i, reason: "The global git config must not be changed." },
  {
    pattern:
      /\b(shutdown|Restart-Computer|Stop-Computer|schtasks|reg\s+add|Set-ItemProperty\s+HKLM)/i,
    reason: "System configuration must not be changed.",
  },
  { pattern: /\bformat\s+[a-z]:/i, reason: "Formatting disks is forbidden." },
];

/**
 * KG Mühendisi'nin çalıştırabileceği komutlar: test/lint/build ve salt okunur araçlar.
 * Kabuk anahtar kelimeleri denetimden önce soyulur (bkz. `commandParts`).
 */
const QA_ALLOWED_COMMANDS =
  /^(git\s+(-C\s+\S+\s+)?(diff|status|log|show|ls-files|ls-tree|ls-remote|rev-parse|check-ignore|blame|describe|cat-file|grep|shortlog|name-rev|remote\s+(-v|show)|worktree\s+list|stash\s+list|branch(?!\s+-[dDmMcC]\b))|npm\s+(test|run\s+(test|lint|typecheck|check|build|format:check)|ls|view)|npx\s+(vitest|jest|tsc|eslint|prettier\s+--check|playwright\s+test)|pnpm\s+(test|lint|typecheck|build)|yarn\s+(test|lint|typecheck|build)|python(3)?\s+-m\s+(pytest|unittest|ruff|mypy|py_compile)|pytest|ruff\s+(check|format\s+--check)|mypy|cargo\s+(test|check|clippy)|go\s+(test|vet|build)|dotnet\s+(test|build)|ls|dir|cat|type|head|tail|wc|find|where|which|pwd|stat|file|basename|dirname|realpath|awk|sed|sort|uniq|cut|tr|grep|rg|egrep|fgrep|diff|cmp|comm|column|nl|jq|printf|echo|true|false|date|env|sha256sum|md5sum|read|xargs\s+(grep|wc|head|cat|ls|stat)|node\s+--version|python\s+--version|belge\s+(bilgi|onizleme|office-pdf)|cad\s+(bilgi|onizleme|sw\s+(bilgi|girisim))|eda\s+(bilgi|erc|drc|gorsel)|Get-Content|Get-ChildItem|Select-String|Measure-Object|Compare-Object)(?=\s|$)/i;

const DELETE_COMMANDS = /^(rm|rmdir|del|erase|rd|Remove-Item|ri)$/i;

export function isInside(base: string, target: string): boolean {
  const rel = relative(resolve(base), resolve(target));
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function isReadable(ctx: LimitContext, abs: string): boolean {
  if (isInside(ctx.worktreePath, abs)) return true;
  return (ctx.readOnlyRoots ?? []).some((root) => isInside(root, abs));
}

function normalizeForMatch(p: string): string {
  return resolve(p).replace(/\\/g, "/").toLowerCase();
}

/** Komut salt okunur köklerden birine değiniyor mu? */
function mentionsReadOnlyRoot(command: string, ctx: LimitContext): boolean {
  const cmd = command.replace(/\\/g, "/").toLowerCase();
  return (ctx.readOnlyRoots ?? []).some((root) => cmd.includes(normalizeForMatch(root)));
}

function pathOf(input: Record<string, unknown>): string | null {
  const candidate = input.file_path ?? input.path ?? input.notebook_path;
  return typeof candidate === "string" && candidate.length > 0 ? candidate : null;
}

function relToWorktree(worktreePath: string, target: string): string {
  return relative(resolve(worktreePath), resolve(target));
}

function isMemoryPath(worktreePath: string, target: string): boolean {
  const rel = relToWorktree(worktreePath, target);
  const first = rel.split(/[\\/]/)[0] ?? "";
  return first === ".memory" || first === ".hafiza";
}

function isProtectedPath(worktreePath: string, target: string): boolean {
  const rel = relToWorktree(worktreePath, target);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return true; // kök veya dışarısı
  const first = rel.split(/[\\/]/)[0] ?? "";
  return first === ".git" || first === ".memory" || first === ".hafiza";
}

/**
 * Komut zincirini parçalara ayırır (&&, ||, ;, |, satır sonu). Tırnak içindeki ayırıcılar bölmez
 * (ör. `sed -n '1p;5p'`).
 */
export function splitCommand(command: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!;
    if (quote) {
      current += ch;
      if (ch === "\\" && quote === '"' && i + 1 < command.length) {
        current += command[++i];
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    const two = command.slice(i, i + 2);
    if (two === "&&" || two === "||") {
      parts.push(current);
      current = "";
      i++;
      continue;
    }
    if (ch === ";" || ch === "|" || ch === "\n" || ch === "\r") {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts.map((s) => s.trim()).filter(Boolean);
}

/**
 * `$( … )` ve ters tırnak içlerini ayrı komutlar olarak çıkarır; dış komutta yer tutucu bırakır.
 * Tek tırnak içi kabuk tarafından yorumlanmadığı için atlanır (ör. awk '{print $(NF)}').
 */
export function extractSubstitutions(command: string): { outer: string; inner: string[] } {
  const inner: string[] = [];
  let outer = "";
  let i = 0;
  let single = false;
  while (i < command.length) {
    if (command[i] === "'") {
      single = !single;
      outer += command[i];
      i++;
    } else if (single) {
      outer += command[i];
      i++;
    } else if (command[i] === "$" && command[i + 1] === "(") {
      let depth = 1;
      let j = i + 2;
      while (j < command.length && depth > 0) {
        if (command[j] === "(") depth++;
        else if (command[j] === ")") depth--;
        j++;
      }
      inner.push(command.slice(i + 2, depth === 0 ? j - 1 : j));
      outer += "SUBST";
      i = j;
    } else if (command[i] === "`") {
      const j = command.indexOf("`", i + 1);
      const end = j === -1 ? command.length : j;
      inner.push(command.slice(i + 1, end));
      outer += "SUBST";
      i = end + 1;
    } else {
      outer += command[i];
      i++;
    }
  }
  return { outer, inner };
}

const SHELL_PREFIX =
  /^(?:(?:do|then|else|elif|if|while|until|time|exec)(?:\s+|$)|[!{(]\s*|\w+=\S*\s+)/i;

/** Parçanın başındaki kabuk anahtar kelimelerini, gruplamayı ve ortam atamalarını soyar. */
export function stripShellKeywords(part: string): string {
  let rest = part.trim();
  for (let n = 0; n < 10; n++) {
    const next = rest.replace(SHELL_PREFIX, "").trim();
    if (next === rest) break;
    rest = next;
  }
  return rest
    .replace(/\s*[)}]+\s*$/, "")
    .replace(/^(?:fi|done|esac|;;)$/i, "")
    .trim();
}

/** Komutun çalışacak tüm parçaları (ikameler dahil), kabuk anahtar kelimeleri soyulmuş hâlde. */
export function commandParts(command: string): string[] {
  const { outer, inner } = extractSubstitutions(command);
  const parts = splitCommand(outer).map(stripShellKeywords);
  for (const sub of inner) parts.push(...commandParts(sub));
  return parts.filter((p) => p.length > 0);
}

/** Döngü/koşul başlıkları ve test ifadeleri komut çalıştırmaz (içlerindeki ikameler ayrıca denetlenir). */
function isShellSyntax(part: string): boolean {
  return (
    /^(?:\[\[?\s|\[$|test\s|for\s+\w+(\s+in\b|$)|case\s|SUBST(\s|$)|true$|false$)/i.test(part) ||
    // yalnızca değişken ataması (F=dosya, X="a b", Y=SUBST): komut çalıştırmaz
    /^\w+=("[^"]*"|'[^']*'|\S*)$/.test(part)
  );
}

/**
 * Silme komutu: hedeflerin tamamı worktree içindeyse (kök, .git, .hafiza hariç) serbesttir —
 * worktree geçici bir kopyadır, silmeler git'te görünür ve teslimde onaya gelir. Aksi hâlde onaya düşer.
 */
function evaluateDeletion(part: string, worktreePath: string): LimitDecision | null {
  if (
    /^xargs\b.*\b(rm|rmdir|del|Remove-Item)\b/i.test(part) ||
    /^find\b.*\s-(delete|exec|execdir|ok)\b/i.test(part)
  ) {
    return {
      decision: "ask",
      reason: "Needs the Director's approval: bulk deletion with targets not known in advance",
      action: "bulk deletion (xargs/find)",
    };
  }
  const tokens = part.split(/\s+/).filter(Boolean);
  const cmd = tokens[0] ?? "";
  if (!DELETE_COMMANDS.test(cmd)) return null;
  const targets = tokens
    .slice(1)
    .filter((t) => !t.startsWith("-"))
    .map((t) => t.replace(/^["']|["']$/g, ""))
    .filter((t) => t && t !== "\\" && !/^\$\(|^`/.test(t));
  if (targets.length === 0) {
    return {
      decision: "ask",
      reason: "Deletion target is unclear",
      action: `file deletion (${cmd})`,
    };
  }
  for (const raw of targets) {
    const base = raw.includes("*") ? raw.split("*")[0]! : raw;
    const abs = isAbsolute(base) ? base : resolve(worktreePath, base);
    if (isProtectedPath(worktreePath, abs)) {
      return {
        decision: "ask",
        reason: `Needs the Director's approval: deletion outside the worktree or in a protected path (${raw})`,
        action: `file deletion (${cmd} ${raw})`,
      };
    }
  }
  return { decision: "allow" };
}

/**
 * Yazma yönlendirmesi var mı? Tırnak içindeki `>` (ör. awk '$1 > 5', echo "a > b") ve
 * 2>&1, 2>/dev/null, >/dev/null gibi zararsız yönlendirmeler sayılmaz.
 */
export function hasWriteRedirect(command: string): boolean {
  const unquoted = command.replace(/'[^']*'/g, "''").replace(/"(?:[^"\\]|\\.)*"/g, '""');
  const stripped = unquoted.replace(/\d?>\s*&\d|\d?>\s*\/dev\/null|>\s*NUL\b/gi, "");
  return /(^|[^<])>/.test(stripped);
}

function qaPartAllowed(part: string): boolean {
  if (isShellSyntax(part)) return true;
  if (/^sed\b.*\s(-[a-zA-Z]*i\b|--in-place)/i.test(part)) return false;
  if (/^find\b.*\s-(delete|exec|execdir|ok|fprint\w*)\b/i.test(part)) return false;
  return QA_ALLOWED_COMMANDS.test(part);
}

function readOnlyPartAllowed(part: string): boolean {
  if (isShellSyntax(part)) return true;
  if (/^find\b.*\s-(delete|exec|execdir|ok|fprint\w*)\b/i.test(part)) return false;
  return READ_ONLY_COMMANDS.test(part);
}

export function evaluateToolUse(
  toolName: string,
  input: Record<string, unknown>,
  ctx: LimitContext,
): LimitDecision {
  if (toolName.startsWith("mcp__workspace__")) return { decision: "allow" };
  if (ALWAYS_DENIED_TOOLS.has(toolName)) {
    return {
      decision: "deny",
      reason: `The ${toolName} tool is not available to Mensyn agents.`,
    };
  }

  // Yalıtım: yasaklı yollara hiçbir araçla erişilmez.
  const target = pathOf(input);
  if (target) {
    const abs = isAbsolute(target) ? target : resolve(ctx.worktreePath, target);
    if (isForbiddenPath(ctx, abs)) {
      return { decision: "deny", reason: `Access to this path is forbidden: ${target}` };
    }
  }

  if (FILE_WRITE_TOOLS.has(toolName)) {
    if (ctx.role === "qa_engineer") {
      return {
        decision: "deny",
        reason: "The QA Engineer does not change files; report the problems.",
      };
    }
    const p = pathOf(input);
    if (!p) return { decision: "deny", reason: "Dosya yolu yok." };
    const abs = isAbsolute(p) ? p : resolve(ctx.worktreePath, p);
    if (!isInside(ctx.worktreePath, abs)) {
      return { decision: "deny", reason: `Cannot write outside the worktree: ${p}` };
    }
    if (isMemoryPath(ctx.worktreePath, abs)) {
      return {
        decision: "deny",
        reason: ".memory/ is read-only; use hafiza_oner to propose a change.",
      };
    }
    return { decision: "allow" };
  }

  if (FILE_READ_TOOLS.has(toolName)) {
    const p = pathOf(input);
    if (!p) return { decision: "allow" }; // Glob/Grep worktree'de çalışır
    const abs = isAbsolute(p) ? p : resolve(ctx.worktreePath, p);
    if (!isReadable(ctx, abs)) {
      return {
        decision: "deny",
        reason: `Cannot read outside the worktree and the project folder: ${p}`,
      };
    }
    return { decision: "allow" };
  }

  if (WEB_TOOLS.has(toolName)) {
    return ctx.role === "research_analyst" ||
      ctx.role === "software_engineer" ||
      ctx.role === "mechanical_engineer" ||
      ctx.role === "electronics_engineer"
      ? { decision: "allow" }
      : { decision: "deny", reason: "This role has no web access." };
  }

  if (toolName === "Bash") {
    const command = typeof input.command === "string" ? input.command : "";
    const forbidden = mentionsForbidden(command, ctx);
    if (forbidden) {
      return {
        decision: "deny",
        reason: `The command touches a forbidden path (${forbidden}); work only in your own working copy.`,
      };
    }
    for (const { pattern, reason } of DENY_PATTERNS) {
      if (pattern.test(command)) return { decision: "deny", reason };
    }
    for (const { pattern, action } of ASK_PATTERNS) {
      if (pattern.test(command)) {
        return { decision: "ask", reason: `Needs the Director's approval: ${action}`, action };
      }
    }
    const parts = commandParts(command);

    // Proje ana klasörüne değinen komutlar yalnızca okuma yapabilir (orijinallere dokunulmaz).
    if (mentionsReadOnlyRoot(command, ctx)) {
      const ok = parts.length > 0 && parts.every(readOnlyPartAllowed);
      if (!ok || hasWriteRedirect(command) || /(^|[\s;&|])cd\s/i.test(command)) {
        return {
          decision: "deny",
          reason:
            "The project main folder is read-only: only read commands such as ls/cat/find/git log; no cd and no writes.",
        };
      }
      return { decision: "allow" };
    }

    if (ctx.role === "qa_engineer") {
      if (hasWriteRedirect(command)) {
        return { decision: "deny", reason: "QA cannot write to files (redirection)." };
      }
      const ok = parts.length > 0 && parts.every(qaPartAllowed);
      if (!ok) {
        return {
          decision: "deny",
          reason: "QA only runs test/lint/build and read-only commands.",
        };
      }
    } else {
      for (const part of parts) {
        const d = evaluateDeletion(part, ctx.worktreePath);
        if (d && d.decision !== "allow") return d;
      }
    }

    // Worktree dışına cd ile çıkma
    const cdMatch = /(^|[\s;&|])cd\s+(["']?)([^"'\s;&|]+)\2/i.exec(command);
    if (cdMatch?.[3]) {
      const target = resolve(ctx.worktreePath, cdMatch[3]);
      if (!isInside(ctx.worktreePath, target)) {
        return { decision: "deny", reason: `Cannot leave the worktree: ${cdMatch[3]}` };
      }
    }
    return { decision: "allow" };
  }

  // Bilinmeyen yerleşik araçlar (TodoWrite vb.) zararsızdır.
  return { decision: "allow" };
}
