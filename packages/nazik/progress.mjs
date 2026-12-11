// Render ilerlemesi (2026-11-25): kare dizili render işinin (Blender, cad calistir) çıktı klasöründeki
// kare dosyalarını sayar; çalışanın betiğine dokunmadan "biten/toplam kare, kare başı süre, kalan, bitiş"
// çıkarır. Çıktı klasörü komut satırındaki var olan klasörlerden (ve Blender `-o`) seçilir; kareler
// klasörde ya da bir alt klasörde (ör. video hattı: render/<çekim>/NNNN.png, her çekim 0000'dan) durur.
// Biten = bütün kare dosyaları (devam kipinde önceki oturumdan kalanlar dahil); hız yalnız bu oturumda
// (iş slotu aldıktan sonra) yazılan karelerden. Toplam: Blender `-s/-e`/`-f` ya da klasördeki JSON'un
// `toplam_kare` alanı; bilinmiyorsa (ya da biten toplamı aştıysa) yok: uydurulmaz.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, normalize, sep } from "node:path";

const FRAME_FILE = /\d{3,}\.(png|exr|jpe?g|tiff?|webp|bmp)$/i;
const TOTAL_KEYS = ["toplam_kare", "toplamKare", "total_frames", "frame_count"];
const JSON_SINIRI = 2_000_000;

/** Komut satırı → parçalar (çift/tek tırnak gözetilir). */
export function split(cmd) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(String(cmd ?? "")))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

/** Blender komut satırından toplam kare (`-s A -e B` / `--frame-start`, `-f N`); yoksa undefined. */
export function blenderTotal(parts) {
  if (!parts.some((p) => /blender(\.exe)?$/i.test(p))) return undefined;
  let s;
  let e;
  let single = 0;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (p === "--") break; // sonrası betiğin argümanları
    const n = Number(parts[i + 1]);
    if (!Number.isInteger(n)) continue;
    if (p === "-s" || p === "--frame-start") s = n;
    else if (p === "-e" || p === "--frame-end") e = n;
    else if (p === "-f" || p === "--render-frame") single++;
  }
  if (s !== undefined && e !== undefined && e >= s) return e - s + 1;
  return single || undefined;
}

/** Komut satırındaki aday çıktı klasörleri (var olan mutlak klasörler + Blender `-o`'nun klasörü). */
export function candidateFolders(parts, exists = isDirectory) {
  const out = new Set();
  parts.forEach((p, i) => {
    const path = p.replace(/^--?[\w-]+=/, "");
    if (!isAbsolute(path)) return;
    const candidate =
      parts[i - 1] === "-o" || parts[i - 1] === "--render-output" ? dirname(path) : path;
    if (exists(candidate)) out.add(normalize(candidate));
  });
  return [...out];
}

function isDirectory(p) {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Klasör (ve bir alt düzey) içindeki kare dosyaları: [{ yol, mtime }]. */
export function frames(dir) {
  const out = [];
  const scan = (d, deep) => {
    let name;
    try {
      name = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of name) {
      const path = join(d, e.name);
      if (e.isDirectory()) {
        if (deep) scan(path, false);
      } else if (FRAME_FILE.test(e.name)) {
        try {
          out.push({ path, mtime: statSync(path).mtimeMs });
        } catch {
          // yazılırken silinen dosya
        }
      }
    }
  };
  scan(dir, true);
  return out;
}

const jsonCache = new Map();

/** Klasörde (ve bir alt düzeyde) `toplam_kare` taşıyan JSON varsa en yenisinin değeri. */
export function jsonTotal(dirs) {
  let best;
  const inspect = (path) => {
    let st;
    try {
      st = statSync(path);
    } catch {
      return;
    }
    if (st.size > JSON_SINIRI) return;
    const k = `${path}|${st.mtimeMs}`;
    let value = jsonCache.get(k);
    if (value === undefined) {
      value = null;
      try {
        const j = JSON.parse(readFileSync(path, "utf8"));
        const v =
          j && typeof j === "object"
            ? TOTAL_KEYS.map((a) => j[a]).find(Number.isInteger)
            : undefined;
        if (v > 0) value = v;
      } catch {
        // bozuk/yarım JSON
      }
      jsonCache.set(k, value);
    }
    if (value && (!best || st.mtimeMs > best.mtime)) best = { value, mtime: st.mtimeMs };
  };
  for (const d of dirs) {
    let name;
    try {
      name = readdirSync(d, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of name) {
      if (e.isFile() && e.name.endsWith(".json")) inspect(join(d, e.name));
      else if (e.isDirectory()) {
        try {
          for (const n of readdirSync(join(d, e.name)))
            if (n.endsWith(".json")) inspect(join(d, e.name, n));
        } catch {
          // okunamayan alt klasör
        }
      }
    }
  }
  return best?.value;
}

const isAncestorOf = (a, b) => b.startsWith(a.endsWith(sep) ? a : a + sep);

/**
 * Kare listesinden ilerleme (saf).
 * @param {{ mtime: number }[]} list  bütün kare dosyaları
 * @param {number} started  iş slotu aldığı an (ms): bundan eski kareler önceki oturumun
 * @param {number | undefined} total
 * @param {number} now
 * @param {boolean} [paused]  duraklatılan işte kalan/bitiş hesaplanmaz
 */
export function computeProgress(list, started, total, now, paused = false) {
  const finished = list.length;
  if (!finished) return undefined;
  const session = list
    .filter((k) => k.mtime >= started)
    .map((k) => k.mtime)
    .sort((a, b) => a - b);
  const out = { bitenKare: finished, oturumKare: session.length };
  if (total && total >= finished) out.toplamKare = total;
  if (session.length) {
    // ilk kare açılış (sahne kurma) süresini de taşır: 2+ karede kareler arası ortalama alınır
    const frameMs =
      session.length >= 2
        ? (session.at(-1) - session[0]) / (session.length - 1)
        : session[0] - started;
    if (frameMs > 0) out.kareMs = Math.round(frameMs);
    if (out.kareMs && out.toplamKare && !paused) {
      const end = Math.max(now, session.at(-1) + out.kareMs * (out.toplamKare - finished));
      out.kalanMs = Math.round(end - now);
      out.bitis = Math.round(end);
    }
  }
  return out;
}

/**
 * Sıra girişi için render ilerlemesi; kare dizili render değilse (ya da kare yoksa) undefined.
 * @param {{ cmd: string, tur?: string, basladi?: string, duraklatildi?: boolean }} g
 * @param {number} [now]
 */
export function renderProgress(g, now = Date.now()) {
  if (g?.tur !== "render") return undefined;
  const started = Date.parse(g.basladi ?? "");
  if (!Number.isFinite(started)) return undefined;
  const parts = split(g.cmd);
  const candidates = candidateFolders(parts);
  if (!candidates.length) return undefined;
  // Kare taşıyan en derin klasör: üst klasör (bölüm) ile çıktı klasörü (render) ikisi de verildiyse
  // önizleme gibi yan klasörlere değil, asıl çıktıya bakılır.
  const full = candidates.map((d) => ({ d, k: frames(d) })).filter((x) => x.k.length);
  const selected = full
    .filter((x) => !full.some((y) => y !== x && isAncestorOf(x.d, y.d)))
    .sort(
      (a, b) =>
        b.k.filter((k) => k.mtime >= started).length -
          a.k.filter((k) => k.mtime >= started).length || b.k.length - a.k.length,
    )[0];
  if (!selected) return undefined;
  const total = blenderTotal(parts) ?? jsonTotal(candidates);
  const r = computeProgress(selected.k, started, total, now, g.duraklatildi);
  return r && { ...r, klasor: selected.d };
}

/** "412/1320 kare · kare başı 5,4 sn · kalan ~1 sa 22 dk (bitiş ~17:05)" (saf). */
export function progressText(i, durationText) {
  if (!i) return "";
  const p = [i.toplamKare ? `${i.bitenKare}/${i.toplamKare} kare` : `${i.bitenKare} kare bitti`];
  if (i.kareMs) p.push(`kare başı ${secondsText(i.kareMs)}`);
  if (i.kalanMs !== undefined && i.bitis !== undefined)
    p.push(`kalan ~${durationText(i.kalanMs)} (bitiş ~${clockText(i.bitis)})`);
  return p.join(" · ");
}

export function secondsText(ms) {
  if (ms >= 60_000) {
    const minutes = Math.floor(ms / 60_000);
    const seconds = Math.round((ms % 60_000) / 1000);
    return seconds ? `${minutes} dk ${seconds} sn` : `${minutes} dk`;
  }
  return `${(ms / 1000).toLocaleString("tr-TR", { maximumFractionDigits: 1, minimumFractionDigits: ms < 10_000 ? 1 : 0 })} sn`;
}

export const clockText = (t) =>
  new Date(t).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
