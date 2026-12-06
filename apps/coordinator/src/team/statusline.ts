// Canlı bağlam (2026-12-06): Claude Code statusline komutuna her güncellemede stdin'den JSON verir;
// 2.1.334'te `context_window` alanı son model isteğinin kullanımını (`current_usage`), pencere
// boyutunu (`context_window_size`) ve yüzdeyi taşır (ilk istekten önce `current_usage` null). Ekip
// terminallerinin statusline komutu bu veriyi rolün dosyasına (`<ekip>\statusline-<rol>.json`) yazar;
// terminal sunucusu halkayı ve döküm katmanını /context beklemeden bundan günceller. Komut ekrana
// bir şey yazmaz (boş çıktıda Claude Code statusline satırı çizmez); kullanıcının kendi statusline'ı
// varsa girdi ona aktarılır ve onun çıktısı yazılır.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { readJsonCached } from "./file-cache";

export const STATUSLINE_HOOK_FILE = "statusline-hook.mjs";

export const STATUSLINE_HOOK = `import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const [file, forward] = process.argv.slice(2);
let input = "";
for await (const part of process.stdin) input += part;
try {
  const j = JSON.parse(input);
  const w = j.context_window ?? {};
  const u = w.current_usage;
  if (file && j.session_id && u) {
    const total = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
    const out = { sessionId: j.session_id, total, window: w.context_window_size ?? 0, model: j.model?.id ?? "" };
    let old = null;
    try {
      old = JSON.parse(readFileSync(file, "utf8"));
    } catch {}
    if (!old || old.sessionId !== out.sessionId || old.total !== out.total || old.window !== out.window) {
      writeFileSync(file + ".tmp", JSON.stringify({ time: new Date().toISOString(), ...out }));
      renameSync(file + ".tmp", file);
    }
  }
} catch {}
if (forward) {
  try {
    const command = Buffer.from(forward, "base64").toString("utf8");
    const r = spawnSync(command, { shell: true, input, encoding: "utf8", timeout: 5000, windowsHide: true });
    process.stdout.write(r.stdout ?? "");
  } catch {}
}
`;

/** Rolün canlı bağlam dosyası (statusline komutu yazar). */
export const statuslineFile = (stateDir: string, role: string) =>
  join(stateDir, `statusline-${role}.json`);

/** Kullanıcının kendi statusline komutu (~/.claude/settings.json); yoksa null. */
export function userStatusLine(home: string = homedir()): string | null {
  try {
    const s = JSON.parse(readFileSync(join(home, ".claude", "settings.json"), "utf8")) as {
      statusLine?: { type?: string; command?: unknown };
    };
    const c = s.statusLine?.command;
    return s.statusLine?.type === "command" && typeof c === "string" && c.trim() ? c : null;
  } catch {
    return null;
  }
}

/** Statusline komutu; yollar `/` ile. Kullanıcının komutu base64 (tırnak kaçışı derdi olmasın). */
export function statuslineCommand(
  stateDir: string,
  roleId: string,
  forward: string | null = userStatusLine(),
): string {
  const path = (p: string) => `"${p.replace(/\\/g, "/")}"`;
  return [
    path(process.execPath),
    path(join(stateDir, STATUSLINE_HOOK_FILE)),
    path(statuslineFile(stateDir, roleId)),
    ...(forward ? [Buffer.from(forward, "utf8").toString("base64")] : []),
  ].join(" ");
}

export interface StatuslineContext {
  /** Yazıldığı an (ISO). */
  time: string;
  sessionId: string;
  /** Son isteğin bağlamı: giriş + önbellekten okunan + önbelleğe yazılan. */
  total: number;
  /** Bağlam penceresi (token). */
  window: number;
  model?: string;
}

/** Dosyayı okur (değişmediyse önbellekten); yoksa ya da bozuksa null. */
export function readStatusline(path: string): StatuslineContext | null {
  try {
    const j = readJsonCached<Partial<StatuslineContext>>(path);
    if (typeof j.sessionId !== "string" || typeof j.time !== "string") return null;
    const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);
    return {
      time: j.time,
      sessionId: j.sessionId,
      total: n(j.total),
      window: n(j.window),
      ...(typeof j.model === "string" && j.model ? { model: j.model } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Canlı toplam ve pencere. Statusline yalnız bu oturumunsa sayılır. Toplam: konuşma kaydında bağlam
 * biliniyorsa (özetlemeden sonra ilk cevaba dek bilinmez) statusline daha yeniyse ondan, değilse
 * kayıttan (statusline 300 ms birleştirir; hızlı adımda bir güncelleme atlanabilir). Pencere
 * statusline'dan; yoksa son /context ölçümünden.
 */
export function liveContext(
  transcript: {
    context: number | null;
    usageTime?: string | undefined;
    window?: number | undefined;
  },
  sl: StatuslineContext | null,
  sessionId: string | undefined,
): { total: number; window: number; time: string } | null {
  const own = sl && sessionId && sl.sessionId === sessionId ? sl : null;
  if (transcript.context === null) return null;
  const usageAt = transcript.usageTime ? Date.parse(transcript.usageTime) : NaN;
  const fresh = own && own.total > 0 && (Number.isNaN(usageAt) || Date.parse(own.time) >= usageAt);
  return {
    total: fresh ? own.total : transcript.context,
    window: own?.window || transcript.window || 0,
    time: fresh ? own.time : (transcript.usageTime ?? own?.time ?? ""),
  };
}
