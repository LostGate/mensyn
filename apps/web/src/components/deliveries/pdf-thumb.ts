"use client";

// PDF'in ilk sayfasını küçük resim olarak çizer (pdf.js, ayrı işçide). Sonuç dosya ve değişme
// zamanına göre bellekte tutulur; aynı anda en fazla iki PDF çizilir, ızgara takılmaz.
import type { Delivery } from "@/lib/deliveries";
import { fileUrl } from "./previewers";

const WIDTH = 480;
const CONCURRENT = 2;

const cache = new Map<string, Promise<string | null>>();
const queue: (() => void)[] = [];
let worker = 0;

type PdfJs = typeof import("pdfjs-dist");
let pdfjs: Promise<PdfJs> | null = null;
function load(): Promise<PdfJs> {
  pdfjs ??= import("pdfjs-dist").then((m) => {
    m.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
    return m;
  });
  return pdfjs;
}

async function inOrder<T>(is: () => Promise<T>): Promise<T> {
  if (worker >= CONCURRENT) await new Promise<void>((r) => queue.push(r));
  worker++;
  try {
    return await is();
  } finally {
    worker--;
    queue.shift()?.();
  }
}

async function draw(url: string): Promise<string | null> {
  const { getDocument } = await load();
  const loading = getDocument({ url });
  const doc = await loading.promise;
  try {
    const page = await doc.getPage(1);
    const first = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: WIDTH / first.width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport, background: "#ffffff" }).promise;
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", 0.86));
    return blob ? URL.createObjectURL(blob) : null;
  } finally {
    void loading.destroy();
  }
}

/** İlk sayfanın görsel adresi (blob:); çizilemezse null. */
export function pdfThumbnail(file: Delivery): Promise<string | null> {
  const url = fileUrl(file);
  const key = `${url}@${file.modifiedAt}`;
  let p = cache.get(key);
  if (!p) {
    p = inOrder(() => draw(url)).catch(() => null);
    cache.set(key, p);
  }
  return p;
}
