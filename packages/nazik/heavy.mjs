// Ağır komut tanıma (2026-10-29): ekip terminallerinin PreToolUse kancası (Bash/PowerShell) tam test
// koşusu, derleme, yük/benchmark/tarama betiği, Blender/ComfyUI/Remotion, Playwright gibi CPU'yu
// dolduran komutları nazik sırasından geçmeden çalıştırtmaz; reddedip `nazik calistir -- …` biçimini
// söyler. Hafif işler (tek test dosyası, lint, git) etkilenmez. Saf fonksiyonlar; kanca: hook.mjs.
// Yanlış alarmda komutun sonuna `# nazik-hafif` eklenir.

/**
 * Yorum ve heredoc/here-string metnini boşlukla, tırnak içini `x` ile örter (tırnaklar kalır: tırnaklı
 * yol tek sözcük olur). Uzunluk ve konum korunur; içerikteki "npm test; …" gibi yazılar komut sayılmaz.
 * @param {string} s
 */
export function ort(s) {
  const out = s.split("");
  const idle = (a, b, d = " ") => {
    for (let k = a; k < b; k++) if (out[k] !== "\n") out[k] = d;
  };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    // heredoc: <<EOF, <<-'EOF', <<"EOF" … satır başında EOF
    const hd = c === "<" ? /^<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1/.exec(s.slice(i)) : null;
    if (hd) {
      const lineEnd = s.indexOf("\n", i);
      if (lineEnd < 0) break;
      const last = new RegExp(`^[\\t ]*${hd[2]}[\\t ]*$`, "m");
      const remaining = s.slice(lineEnd + 1);
      const m = last.exec(remaining);
      const end = m ? lineEnd + 1 + m.index + m[0].length : s.length;
      idle(lineEnd + 1, end);
      i = end;
      continue;
    }
    // PowerShell here-string: @' … '@ / @" … "@
    if (c === "@" && (s[i + 1] === "'" || s[i + 1] === '"')) {
      const q = s[i + 1];
      const j = s.indexOf(`\n${q}@`, i + 2);
      const end = j < 0 ? s.length : j + 3;
      idle(i, end);
      i = end;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== c) j += c === '"' && (s[j] === "\\" || s[j] === "`") ? 2 : 1;
      idle(i + 1, Math.min(j, s.length), "x");
      i = j + 1;
      continue;
    }
    if (c === "#" && (i === 0 || /\s/.test(s[i - 1]))) {
      const j = s.indexOf("\n", i);
      const end = j < 0 ? s.length : j;
      idle(i, end);
      i = end;
      continue;
    }
    i++;
  }
  return out.join("");
}

/** Komut parçaları: `&& || ; | & ( ) { }` ve satır sonuyla ayrılır; [başlangıç, bitiş) konumlarıyla. */
export function parts(masked) {
  const out = [];
  const re = /&&|\|\||[;|&(){}\n]/g;
  let start = 0;
  for (let m; (m = re.exec(masked));) {
    // 2>&1, >&2 yönlendirmesi ayırıcı değil
    if (m[0] === "&" && /[<>]$/.test(masked.slice(0, m.index))) continue;
    out.push([start, m.index]);
    start = m.index + m[0].length;
  }
  out.push([start, masked.length]);
  return out.filter(([a, b]) => masked.slice(a, b).trim());
}

/** Sözcükler (konumlarıyla): sınırlar örtülü metinden, metin özgün komuttan. */
function words(masked, original, a, b) {
  const out = [];
  for (const m of masked.slice(a, b).matchAll(/\S+/g))
    out.push({ t: original.slice(a + m.index, a + m.index + m[0].length), i: a + m.index });
  return out;
}

/** Yolsuz, uzantısız küçük harf ad: C:\x\vitest.mjs → vitest, .bin/tsc.cmd → tsc. */
const name = (t) =>
  t
    .replace(/^["']|["']$/g, "")
    .split(/[\\/]/)
    .pop()
    .toLowerCase()
    .replace(/\.(exe|cmd|bat|ps1|mjs|cjs|js)$/, "");

// Kabuk düzeyindeki sarmalayıcılar: `nazik calistir -- ` bunlardan sonra eklenir (timeout 600 npm test).
const SHELL_PREFIX = new Set([
  "time",
  "exec",
  "nohup",
  "nice",
  "sudo",
  "call",
  "cmd",
  "/c",
  "start",
  "/b",
  "env",
  "&",
]);
// Komutun parçası olan çağırıcılar: npx vitest → nazik calistir -- npx vitest
const CALLER = new Set(["npx", "bunx", "-y", "--yes"]);
/** nazik komutunun adları (eski · yeni) ile `calistir` ve `--kapanir` karşılıkları. */
const THROTTLE_NAME = new Set(["nazik", "throttle"]);
const RUN_NAME = new Set(["calistir", "run"]);
const EXITS_FLAGS = new Set(["--kapanir", "--exits"]);
/** Yanlış alarm işareti (eski · yeni ad). */
const LIGHT = /#\s*(?:nazik-hafif|throttle-light)\b/i;
const SCRIPT_RUNNER = new Set([
  "node",
  "tsx",
  "python",
  "python3",
  "py",
  "deno",
  "bun",
  "ts-node",
]);

const HEAVY_SCRIPT =
  /^(yuk|load|loadtest|bench|benchmark|stress|tarama|crawl|scrape|toplu)([-_.][\w.-]*)?\.(m?[jt]sx?|cjs|py)$|[-_.](yuk|load|bench|benchmark|stress|tarama|crawl)\.(m?[jt]sx?|cjs|py)$/i;
const HEAVY_NPM_SCRIPT =
  /^(test|build|typecheck|paket|package|make|dist|e2e|render|bench|benchmark|yuk|load|stress|tarama)([:.-].*)?$/i;
const TEST_SCRIPT = /^(test|e2e)([:.-].*)?$/i;

// vitest/jest bayraklarından değer alanlar (bir sonraki sözcük konumsal filtre değil).
const VALUE_FLAGS = new Set([
  "-t",
  "--testnamepattern",
  "--project",
  "-c",
  "--config",
  "-r",
  "--root",
  "--dir",
  "--reporter",
  "--pool",
  "--maxworkers",
  "--minworkers",
  "--environment",
  "--mode",
  "--shard",
  "--outputfile",
  "--exclude",
  "--testtimeout",
  "-w",
  "--workspace",
  "--prefix",
]);

/** Konumsal (dosya/filtre) argüman var mı: bayrak ve bayrak değerleri dışında bir sözcük. */
function hasPositional(args) {
  for (let k = 0; k < args.length; k++) {
    const a = args[k].toLowerCase();
    if (a === "--") continue;
    if (a.startsWith("-")) {
      if (!a.includes("=") && VALUE_FLAGS.has(a)) k++;
      continue;
    }
    if (/^[<>]|^\d?>/.test(a)) break; // yönlendirme
    return true;
  }
  return false;
}

// Kapanmayan komutlar (2026-11-02): dev/önizleme sunucusu, izleme (watch) kipi, Electron penceresi.
// Kendiliğinden bitmez; nazik'e girerse slotu sonsuza dek tutar (arkasındaki render/test bekler).
const SERVER_SCRIPT =
  /^(dev|serve|start|preview|watch|storybook)([:.-].*)?$|[:.-](dev|serve|watch|preview)$/i;
/**
 * Alt komutla sunucu açan araçlar: araç → sunucu alt komutları. "" alt komutsuz çağrı demektir
 * (`vite`, `vite --port 3000`, `vite apps/web`): TEK_SEFERLIK dışındaki her çağrı sunucudur.
 */
const SERVER_SUB = {
  next: ["dev", "start"],
  vite: ["", "dev", "serve", "preview"],
  nuxt: ["dev", "preview"],
  nuxi: ["dev", "preview"],
  astro: ["dev", "preview"],
  remix: ["dev"],
  "electron-vite": ["", "dev", "preview"],
  webpack: ["serve", "watch"],
  remotion: ["studio", "preview"],
  wrangler: ["dev"],
  expo: ["start"],
  storybook: ["dev"],
  vercel: ["dev"],
  netlify: ["dev"],
  firebase: ["serve", "emulators:start"],
  ng: ["serve"],
  hugo: ["server", "serve"],
  jekyll: ["serve"],
  flask: ["run"],
};
/** Alt komutsuz çağrısı sunucu olan araçların biten alt komutları. */
const ONE_SHOT = new Set([
  "build",
  "optimize",
  "lint",
  "test",
  "export",
  "info",
  "init",
  "check",
  "typecheck",
  "generate",
]);
/** Her çağrısı sunucu/izleme olan araçlar. */
const SERVER_TOOL = new Set([
  "electron",
  "nodemon",
  "http-server",
  "serve",
  "live-server",
  "browser-sync",
  "json-server",
  "webpack-dev-server",
  "uvicorn",
  "ts-node-dev",
  "tsx-watch",
]);

/**
 * Sözcükleri verilmiş tek komut (ön ek atılmış: ilk sözcük asıl araç) kapanmayan mı: nedeni ya da null.
 * @param {string[]} args  [araç, …argümanlar]
 */
function serverDecision(args) {
  const [firstArg, ...remaining] = args;
  let start = name(firstArg ?? "");
  let a = remaining;
  if (SCRIPT_RUNNER.has(start)) {
    // node --watch x.mjs; python -m http.server; node node_modules/vite/bin/vite.js
    if (a.some((x) => /^--watch(-path)?(=|$)/.test(x))) return `${start} --watch`;
    if (a[0] === "-m" && /^(http\.server|uvicorn|flask)$/.test(a[1] ?? ""))
      return `${start} -m ${a[1]}`;
    let j = 0;
    while (j < a.length && a[j].startsWith("-")) j++;
    const b = name(a[j] ?? "");
    if (!(b in SERVER_SUB) && !SERVER_TOOL.has(b) && !["tsc", "vitest", "jest"].includes(b))
      return null;
    start = b;
    a = a.slice(j + 1);
  }
  const first = (a.find((x) => !x.startsWith("-")) ?? "").toLowerCase();
  const version = a.some((x) => /^(-v|--version|-h|--help)$/i.test(x));
  if (version) return null;
  const watch = a.some((x) => /^--watch(all)?(=true)?$/i.test(x));
  switch (start) {
    case "npm":
    case "pnpm":
    case "yarn":
    case "bun": {
      const withoutFlags = [];
      for (let k = 0; k < a.length; k++) {
        if (a[k] === "--") break;
        if (a[k].startsWith("-")) {
          if (!a[k].includes("=") && /^(-w|--workspace|--prefix|-C|--dir|--filter|-F)$/.test(a[k]))
            k++;
          continue;
        }
        withoutFlags.push(a[k]);
      }
      const [k1, k2] = withoutFlags;
      const script =
        k1 === "run" || k1 === "run-script" ? k2 : k1 === "start" || start !== "npm" ? k1 : null;
      if (script && SERVER_SCRIPT.test(script)) return `${start} run ${script}`;
      // npm run build -- --watch
      const later = a.indexOf("--");
      if (script && later >= 0 && a.slice(later + 1).some((x) => /^(--watch|-w)$/.test(x)))
        return `${start} run ${script} -- --watch`;
      return null;
    }
    case "tsc":
    case "vue-tsc":
      return a.some((x) => /^(--watch|-w)$/.test(x)) ? `${start} --watch` : null;
    case "jest":
      return watch ? `jest --watch` : null;
    case "vitest":
      if (first === "watch" || first === "dev") return `vitest ${first}`;
      return watch ? "vitest --watch" : null;
    default:
      if (SERVER_TOOL.has(start)) return start === "electron" ? "Electron penceresi" : start;
      if (start in SERVER_SUB) {
        const sub = SERVER_SUB[start];
        if (sub.includes(first)) return `${start}${first ? ` ${first}` : ""}`;
        if (sub.includes("") && !ONE_SHOT.has(first)) return start;
      }
      if (watch) return `${start} --watch`;
      return null;
  }
}

/**
 * Komut satırı kapanmayan bir komut mu (dev/önizleme sunucusu, watch, Electron penceresi). `nazik
 * calistir -- X` biçiminde X'e bakılır (`--kapanir` bayrağı varsa atlanır). Bulunanlar { neden,
 * nazikli } listesi; yoksa boş dizi.
 * @param {string} command
 */
export function serverCommand(command) {
  if (typeof command !== "string" || !command.trim()) return [];
  if (LIGHT.test(command)) return [];
  const o = ort(command);
  const out = [];
  for (const [a, b] of parts(o)) {
    const w = words(o, command, a, b);
    const b0 = commandHead(w);
    if (!b0) continue;
    let t = w.slice(b0.k).map((x) => x.t);
    let throttled = false;
    // Eski ve yeni ad: nazik calistir · throttle run (komut-adlari.mjs)
    const isThrottleJob =
      THROTTLE_NAME.has(name(t[0]))
        ? RUN_NAME.has(t[1])
        : SCRIPT_RUNNER.has(name(t[0])) &&
          /nazik[\\/](bin[\\/]\.\.[\\/])?cli\.mjs["']?$/i.test(t[1] ?? "") &&
          RUN_NAME.has(t[2]);
    if (isThrottleJob) {
      const separator = t.indexOf("--");
      if (separator < 0 || t.slice(0, separator).some((x) => EXITS_FLAGS.has(x))) continue;
      t = t.slice(separator + 1);
      throttled = true;
      // nazik calistir -- npx vite: çağırıcıları da at
      const inner = commandHead(t.map((x, i) => ({ t: x, i })));
      if (!inner) continue;
      t = t.slice(inner.k);
    }
    const reason = serverDecision(t);
    if (reason) out.push({ reason, throttled });
  }
  return out;
}

/**
 * Komutun başı: ortam atamaları (FOO=1), kabuk sarmalayıcıları, `timeout N` ve çağırıcılar (npx,
 * pnpm exec) atlanır. { i: `nazik calistir -- ` eklenecek konum, k: asıl komut sözcüğü } ya da null.
 * @param {{ t: string, i: number }[]} w
 */
function commandHead(w) {
  let k = 0;
  for (;;) {
    const t = w[k]?.t ?? "";
    if (/^[A-Za-z_]\w*=/.test(t) || SHELL_PREFIX.has(t.toLowerCase())) k++;
    else if (name(t) === "timeout" && /^\d/.test(w[k + 1]?.t ?? "")) k += 2;
    else break;
  }
  if (k >= w.length) return null;
  const i = w[k].i;
  for (;;) {
    const t = w[k]?.t ?? "";
    if (CALLER.has(t.toLowerCase()) || CALLER.has(name(t))) k++;
    else if (/^(pnpm|yarn)$/.test(name(t)) && /^(exec|dlx)$/.test(w[k + 1]?.t ?? "")) k += 2;
    else break;
  }
  return k < w.length ? { i, k } : null;
}

/**
 * Tek komut parçası ağır mı. Ağırsa { neden, i } (i: `nazik calistir -- ` eklenecek konum), değilse null.
 * @param {{ t: string, i: number }[]} w
 */
function partDecision(w) {
  const b0 = commandHead(w);
  if (!b0) return null;
  // kapanmayan komut (dev sunucusu, watch) ağır sayılmaz: nazik'e girmez (sunucuKomut)
  if (serverDecision(w.slice(b0.k).map((x) => x.t))) return null;
  const { i } = b0;
  let k = b0.k;
  let start = name(w[k].t);
  let args = w.slice(k + 1).map((x) => x.t);
  if (SCRIPT_RUNNER.has(start)) {
    // node [bayraklar] betik …; python -m …
    let j = 0;
    while (j < args.length && args[j].startsWith("-") && args[j] !== "-m") {
      if (/^--(import|require|loader|env-file)$/.test(args[j]) || args[j] === "-r") j++;
      j++;
    }
    if (args[j] === "-m") j++;
    const script = args[j] ?? "";
    if (/comfyui/i.test(w.map((x) => x.t).join(" ")) && /main\.py$/i.test(script))
      return { reason: "ComfyUI", i };
    if (
      HEAVY_SCRIPT.test(
        script
          .replace(/^["']|["']$/g, "")
          .split(/[\\/]/)
          .pop(),
      )
    )
      return { reason: `yük/benchmark/tarama betiği (${script.split(/[\\/]/).pop()})`, i };
    const b = name(script);
    if (
      ![
        "vitest",
        "jest",
        "tsc",
        "next",
        "vite",
        "remotion",
        "playwright",
        "electron-builder",
      ].includes(b)
    )
      return null;
    start = b;
    args = args.slice(j + 1);
  }
  const sub = (args[0] ?? "").toLowerCase();
  const isVersion = args.some((a) => /^(-v|--version|-h|--help)$/i.test(a));
  switch (start) {
    case "npm":
    case "pnpm":
    case "yarn":
    case "bun": {
      let script = null;
      let remaining = [];
      // npm [-w x] test / npm run test:x / npm run-script build
      const ar = [...args];
      const withoutFlags = [];
      for (let k2 = 0; k2 < ar.length; k2++) {
        const a = ar[k2];
        if (a === "--") {
          withoutFlags.push(...["--", ...ar.slice(k2 + 1)]);
          break;
        }
        if (a.startsWith("-")) {
          if (!a.includes("=") && /^(-w|--workspace|--prefix|-C|--dir|--filter|-F)$/.test(a)) k2++;
          continue;
        }
        withoutFlags.push(a);
      }
      const [k1, k2] = withoutFlags;
      if (k1 === "test" || k1 === "t" || (start !== "npm" && k1 && HEAVY_NPM_SCRIPT.test(k1))) {
        script = k1 === "t" ? "test" : k1;
        remaining = withoutFlags.slice(1);
      } else if ((k1 === "run" || k1 === "run-script") && k2 && HEAVY_NPM_SCRIPT.test(k2)) {
        script = k2;
        remaining = withoutFlags.slice(2);
      }
      if (!script) return null;
      if (TEST_SCRIPT.test(script)) {
        // npm test -- <dosya>: tek dosya/filtre hafif
        const later = remaining.indexOf("--");
        if (later >= 0 && hasPositional(remaining.slice(later + 1))) return null;
        if (start !== "npm" && hasPositional(remaining.filter((a) => a !== "--"))) return null;
        return { reason: `tam test koşusu (${start} ${script})`, i };
      }
      return { reason: `${script} betiği (${start} run ${script})`, i };
    }
    case "vitest":
    case "jest": {
      if (isVersion || sub === "list" || sub === "init") return null;
      const a2 = /^(run|watch|dev|related|bench)$/.test(sub) ? args.slice(1) : args;
      if (sub === "bench") return { reason: "vitest bench", i };
      if (hasPositional(a2)) return null;
      return { reason: `tam test koşusu (${start})`, i };
    }
    case "tsc":
    case "vue-tsc":
      return isVersion ? null : { reason: `derleme/tip denetimi (${start})`, i };
    case "next":
    case "vite":
    case "nuxt":
      return sub === "build" ? { reason: `derleme (${start} build)`, i } : null;
    case "electron-builder":
    case "electron-packager":
      return isVersion ? null : { reason: `Electron paketleme (${start})`, i };
    case "electron-forge":
      return /^(make|package|publish)$/.test(sub)
        ? { reason: `Electron paketleme (${start} ${sub})`, i }
        : null;
    case "remotion":
      return /^(render|still|benchmark)$/.test(sub) ? { reason: `Remotion ${sub}`, i } : null;
    case "playwright":
      return sub === "test" ? { reason: "Playwright test koşusu", i } : null;
    case "blender":
      return isVersion ? null : { reason: "Blender", i };
    case "comfy":
      return sub === "launch" ? { reason: "ComfyUI", i } : null;
    case "k6":
    case "autocannon":
    case "artillery":
    case "hyperfine":
    case "lighthouse":
    case "wrk":
    case "ab":
      return isVersion ? null : { reason: `yük/benchmark (${start})`, i };
    case "cargo":
      return /^(build|test|bench)$/.test(sub) ? { reason: `cargo ${sub}`, i } : null;
    default:
      return null;
  }
}

/**
 * Komut satırı nazik'ten geçmeden ağır iş başlatıyor mu.
 * @param {string} command
 * @returns {{ agir: false } | { agir: true, reasons: string[], suggestion: string }}
 */
export function heavyCommand(command) {
  if (typeof command !== "string" || !command.trim()) return { agir: false };
  if (LIGHT.test(command)) return { agir: false };
  const o = ort(command);
  const found = [];
  for (const [a, b] of parts(o)) {
    const w = words(o, command, a, b);
    const k = partDecision(w);
    if (k) found.push(k);
  }
  if (!found.length) return { agir: false };
  let suggestion = command;
  for (const { i } of [...found].sort((x, y) => y.i - x.i))
    suggestion = `${suggestion.slice(0, i)}throttle run -- ${suggestion.slice(i)}`;
  return { agir: true, reasons: [...new Set(found.map((x) => x.reason))], suggestion };
}

/**
 * Kapanmayan komutun nazik'e alınmama nedeni (kanca ve `nazik calistir` aynı metni yazar). Ajanlara giden
 * talimat olduğu için İngilizce (dil geçişi #142); komut adları yeni adlarla.
 */
export function serverRejectionText(reasons) {
  return [
    `A dev server is not started with throttle (${[...new Set(reasons)].join(", ")}): it never exits, holds the heavy-job slot forever and the renders/tests behind it wait.`,
    "Instead start it without throttle, with run_in_background; when you are done, stop it by the PID you started.",
    "If the command really exits by itself: throttle run --exits -- <command>",
  ].join("\n");
}

/** PreToolUse kanca kararı (saf): girdi Claude Code kanca JSON'u; ağırsa reddetme çıktısı, değilse null. */
export function hookDecision(input) {
  const tool = input?.tool_name;
  if (tool !== "Bash" && tool !== "PowerShell") return null;
  const command = input?.tool_input?.command;
  const s = serverCommand(command).filter((x) => x.throttled);
  if (s.length)
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: serverRejectionText(s.map((x) => x.reason)),
      },
    };
  const k = heavyCommand(command);
  if (!k.agir) return null;
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: [
        `A heavy job must go through the throttle queue (${k.reasons.join(", ")}): machine-wide only one heavy job runs at a time, the others wait in the queue; the job closes when its parent session closes.`,
        `Run this instead: ${k.suggestion}`,
        "Queue: `throttle jobs`. If it will take long, start it with run_in_background. Only on a false alarm (the command really is light) add `# throttle-light` at the end.",
      ].join("\n"),
    },
  };
}
