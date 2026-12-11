// Sunucu tarafı küçük resim: görsel, PDF (ilk sayfa), video (kare + süre), Office (gömülü küçük resim).
// Sonuçlar diske önbelleklenir; anahtar dosya yolu + boyut + değişme zamanı + genişlik.
import { dataPlaceResolve, keyedResolve } from "@workspace/shared/yerlesim";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";

export type Thumbnail = { veri: Buffer; tur: "image/webp"; sure?: number };

const IMAGE = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp"]);
const VIDEO = new Set([".mp4", ".m4v", ".webm", ".mov"]);
const OFFICE = new Set([".docx", ".pptx", ".xlsx"]);
const QUALITY = 75;
const NEGATIVE_MS = 60_000;

/** Önbellek kökü: LAND_CACHE_ROOT (test/deneme), DB_PATH yanı, yoksa geçici klasör. */
export function cacheRoot(sub: string): string {
  const root = process.env.LAND_CACHE_ROOT ?? process.env.TESLIM_ONBELLEK_KOKU;
  // `sub` eski adla verilir (teslim-kucuk, teslim-ozet); çözümleyici diskteki adı seçer.
  if (root) return keyedResolve(root, "veri/onbellek", sub);
  const db = process.env.DB_PATH;
  return db
    ? keyedResolve(dataPlaceResolve(join(db, ".."), "onbellek"), "veri/onbellek", sub)
    : join(tmpdir(), "workspace-onbellek", sub);
}

/** Dosyaya ve boyuta bağlı önbellek anahtarı (içerik değişince değişir). */
export function cacheKey(full: string, extra: string | number = ""): string | null {
  try {
    const st = statSync(full);
    return createHash("sha1")
      .update(`${full.toLowerCase()}|${st.size}|${st.mtimeMs}|${extra}`)
      .digest("hex");
  } catch {
    return null;
  }
}

// En fazla 2 eşzamanlı üretim; aynı anahtar tek üretimi paylaşır.
const MAX = 2;
let worker = 0;
const order: Array<() => void> = [];
const productions = new Map<string, Promise<unknown>>();
const negative = new Map<string, number>();

async function inOrder<T>(is: () => Promise<T>): Promise<T> {
  while (worker >= MAX) await new Promise<void>((resolve) => order.push(resolve));
  worker++;
  try {
    return await is();
  } finally {
    worker--;
    order.shift()?.();
  }
}

/** Sıraya girip üretir; aynı anahtara gelen eşzamanlı istekler tek üretimi paylaşır. */
export function shared<T>(key: string, generate: () => Promise<T>): Promise<T> {
  const current = productions.get(key) as Promise<T> | undefined;
  if (current) return current;
  const p = inOrder(generate).finally(() => productions.delete(key));
  productions.set(key, p);
  return p;
}

async function sharpWebp(input: Buffer, width: number): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  return sharp(input, { failOn: "none", limitInputPixels: 400_000_000 })
    .rotate()
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: QUALITY })
    .toBuffer();
}

async function pdfFirstPage(full: string, width: number): Promise<Buffer | null> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { createCanvas } = await import("@napi-rs/canvas");
  const task = pdfjs.getDocument({
    data: new Uint8Array(readFileSync(full)),
    useSystemFonts: true,
    disableFontFace: true,
    verbosity: 0,
  });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(1);
    const first = page.getViewport({ scale: 1 });
    // İki katı çöz (keskin küçültme), en fazla 2000 px genişlik.
    const scale = Math.min(Math.max((width * 2) / first.width, 0.1), 2000 / first.width);
    const vp = page.getViewport({ scale });
    const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({
      canvas: canvas as unknown as HTMLCanvasElement,
      canvasContext: ctx as unknown as CanvasRenderingContext2D,
      viewport: vp,
    }).promise;
    return await sharpWebp(canvas.toBuffer("image/png"), width);
  } finally {
    await task.destroy();
  }
}

function run(command: string, args: string[]): Promise<{ out: Buffer; err: string }> {
  return new Promise((resolve, rejection) => {
    execFile(
      command,
      args,
      { windowsHide: true, timeout: 20_000, encoding: "buffer", maxBuffer: 64 * 1024 * 1024 },
      (error, out, err) => {
        if (error) return rejection(error);
        resolve({ out: out as Buffer, err: (err as Buffer).toString("utf8") });
      },
    );
  });
}

/** Video süresi (saniye): ffprobe, yoksa ffmpeg stderr "Duration". Bulunamazsa null. */
export async function videoDuration(full: string): Promise<number | null> {
  try {
    const { out } = await run("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=nw=1:nk=1",
      full,
    ]);
    const s = parseFloat(out.toString("utf8").trim());
    if (Number.isFinite(s) && s > 0) return s;
  } catch {
    /* ffprobe yok ya da okuyamadı */
  }
  try {
    // ffmpeg çıktısız -i çağrısı hata verir; süre stderr'dedir.
    const err = await new Promise<string>((resolve) => {
      execFile(
        "ffmpeg",
        ["-hide_banner", "-i", full],
        { windowsHide: true, timeout: 20_000 },
        (_h, _o, e) => resolve(String(e)),
      );
    });
    const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(err);
    if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  } catch {
    /* yok */
  }
  return null;
}

async function videoFrame(
  full: string,
  width: number,
  duration: number | null,
): Promise<Buffer | null> {
  const an = duration && duration > 0 ? Math.min(1, duration * 0.1) : 0;
  const attempt = async (t: number) => {
    const { out } = await run("ffmpeg", [
      "-v",
      "error",
      "-ss",
      t.toFixed(2),
      "-i",
      full,
      "-frames:v",
      "1",
      "-vf",
      `scale='min(${width},iw)':-2`,
      "-f",
      "image2pipe",
      "-c:v",
      "png",
      "-",
    ]);
    return out.length ? out : null;
  };
  const frame =
    (await attempt(an).catch(() => null)) ?? (an > 0 ? await attempt(0).catch(() => null) : null);
  return frame ? sharpWebp(frame, width) : null;
}

async function officeSmall(full: string, width: number): Promise<Buffer | null> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(readFileSync(full));
  for (const name of [
    "docProps/thumbnail.jpeg",
    "docProps/thumbnail.jpg",
    "docProps/thumbnail.png",
  ]) {
    const f = zip.file(name);
    if (f) return sharpWebp(await f.async("nodebuffer"), width);
  }
  return null; // emf vb. desteklenmez
}

/** Küçük resim üretir (önbellekli). Üretilemezse null. Video için `sure` de döner. */
export async function thumbnail(full: string, width = 480): Promise<Thumbnail | null> {
  const ext = extname(full).toLowerCase();
  if (!(IMAGE.has(ext) || ext === ".pdf" || VIDEO.has(ext) || OFFICE.has(ext))) return null;
  const key = cacheKey(full, width);
  if (!key) return null;
  const root = cacheRoot("teslim-kucuk");
  const file = join(root, `${key}.webp`);
  const meta = join(root, `${key}.json`);
  const read = (): Thumbnail | null => {
    try {
      const data = readFileSync(file);
      let duration: number | undefined;
      try {
        duration = (JSON.parse(readFileSync(meta, "utf8")) as { sure?: number }).sure;
      } catch {
        /* süre yok */
      }
      return {
        veri: data,
        tur: "image/webp",
        ...(duration !== undefined ? { sure: duration } : {}),
      };
    } catch {
      return null;
    }
  };
  const existing = read();
  if (existing) return existing;
  const reject = negative.get(key);
  if (reject && Date.now() - reject < NEGATIVE_MS) return null;

  return shared(`k:${key}`, async () => {
    const repeat = read();
    if (repeat) return repeat;
    try {
      let data: Buffer | null;
      let duration: number | undefined;
      if (IMAGE.has(ext)) data = await sharpWebp(readFileSync(full), width);
      else if (ext === ".pdf") data = await pdfFirstPage(full, width);
      else if (VIDEO.has(ext)) {
        const s = await videoDuration(full);
        if (s !== null) duration = s;
        data = await videoFrame(full, width, s);
      } else data = await officeSmall(full, width);
      if (!data) throw new Error("could not generate");
      mkdirSync(root, { recursive: true });
      writeFileSync(file, data);
      if (duration !== undefined) writeFileSync(meta, JSON.stringify({ sure: duration }));
      return {
        veri: data,
        tur: "image/webp" as const,
        ...(duration !== undefined ? { sure: duration } : {}),
      };
    } catch {
      negative.set(key, Date.now());
      return null;
    }
  });
}
