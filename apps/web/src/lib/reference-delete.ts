// Referans silme: yalnız `veri\referanslar\<alan>\<konu>` klasörü silinir. Kalıcı silme yok:
// klasör önce gizli `.silinen\<kimlik>\` alanına taşınır, INDEX.md satırı çıkarılır ("Geri al"
// anında çalışsın); bekleme süresi dolunca klasör Windows Geri Dönüşüm Kutusu'na gönderilir.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join, relative, resolve, sep } from "node:path";
import { keyedResolve } from "@workspace/shared/yerlesim";
import { backToReturnSend } from "@/lib/recycle";
import { referenceRoot } from "@/lib/references";

/** Gizli bekleme alanı (taramada `.` ile başlayan klasörler zaten görünmez). */
export const DELETED = ".silinen";
/** Bekleme alanı klasörü: `.silinen` (eski) ya da `.deleted` (yeni), diskte hangisi varsa. */
const waitingRoot = (root: string): string => keyedResolve(root, "veri/referanslar", DELETED);
/** Bu süreden eski bekleyenler Geri Dönüşüm Kutusu'na gider; "Geri al" bildirimi bundan kısa. */
export const UNDO_DURATION_MS = 15_000;

const IDENTITY = /^[0-9]{13}-[0-9a-f]{8}$/;
/** Klasör adı parçası: boş, `.`/`..`, gizli, ayraç ya da Windows'ta yasak karakter yok. */
const NAME = /^[^\\/:*?"<>|\x00-\x1f]+$/;

function validName(p: unknown): p is string {
  return (
    typeof p === "string" &&
    p.length <= 200 &&
    p.trim() === p &&
    !p.startsWith(".") &&
    !p.endsWith(".") &&
    NAME.test(p)
  );
}

interface Entry {
  alan: string;
  konu: string;
  /** INDEX.md'den çıkarılan satırlar ve eski sıraları. */
  satirlar: { sira: number; metin: string }[];
  zaman: number;
}

/**
 * Silinecek klasörün mutlak yolu: tam olarak `<kök>\<alan>\<konu>`, gerçek bir klasör (bağlantı
 * değil) ve gerçek yolu da kökün içinde. Aksi hâlde null.
 */
export function deletableFolder(field: unknown, topic: unknown, root: string): string | null {
  if (!validName(field) || !validName(topic)) return null;
  const fullRoot = resolve(root);
  const path = resolve(fullRoot, field, topic);
  // Tam iki seviye aşağıda olmalı (ne kökün kendisi ne alan klasörü ne daha derini).
  const rel = relative(fullRoot, path).split(sep);
  if (rel.length !== 2 || rel[0] !== field || rel[1] !== topic) return null;
  try {
    for (const p of [join(fullRoot, field), path]) {
      const s = lstatSync(p);
      if (s.isSymbolicLink() || !s.isDirectory()) return null;
    }
    const realRoot = realpathSync(fullRoot);
    const real = realpathSync(path);
    if (relative(realRoot, real).split(sep).length !== 2) return null;
    if (!real.startsWith(realRoot + sep)) return null;
  } catch {
    return null;
  }
  return path;
}

function isIndexLine(line: string, field: string, topic: string): boolean {
  const p = line
    .replace(/^\s*[-*]\s+/, "")
    .split(" · ")
    .map((s) => s.trim());
  return p.length >= 3 && p[0] === field && p[1] === topic;
}

function indexPath(root: string) {
  return join(root, "INDEX.md");
}

/** INDEX.md'den o referansın satırlarını çıkarır; çıkarılanları döndürür. */
function removeFromIndex(root: string, field: string, topic: string): Entry["satirlar"] {
  let text: string;
  try {
    text = readFileSync(indexPath(root), "utf8");
  } catch {
    return [];
  }
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const outgoing: Entry["satirlar"] = [];
  const remaining = lines.filter((s, i) => {
    if (!isIndexLine(s, field, topic)) return true;
    outgoing.push({ sira: i, metin: s });
    return false;
  });
  if (outgoing.length) writeFileSync(indexPath(root), remaining.join(eol), "utf8");
  return outgoing;
}

/** Çıkarılan satırları eski yerlerine geri koyar (dosya değiştiyse en yakın yere). */
function putBackInIndex(root: string, record: Entry) {
  if (!record.satirlar.length) return;
  let text = "";
  try {
    text = readFileSync(indexPath(root), "utf8");
  } catch {
    /* INDEX yoksa yeniden oluşur */
  }
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text ? text.split(/\r?\n/) : [];
  for (const { sira: order, metin: s } of record.satirlar) {
    if (lines.some((x) => isIndexLine(x, record.alan, record.konu) && x === s)) continue;
    // Sondaki boş satırın önüne ekle ki dosya sonu düzeni bozulmasın.
    const last = lines.length && lines.at(-1) === "" ? lines.length - 1 : lines.length;
    lines.splice(Math.min(order, last), 0, s);
  }
  writeFileSync(indexPath(root), lines.join(eol), "utf8");
}

export type DeleteResult = { ok: true; kimlik: string } | { ok: false; neden: "gecersiz" | "hata" };

/** Referansı bekleme alanına taşır ve INDEX satırını çıkarır. */
export function deleteReference(
  field: unknown,
  topic: unknown,
  root: string | null = referenceRoot(),
): DeleteResult {
  if (!root) return { ok: false, neden: "gecersiz" };
  const folder = deletableFolder(field, topic, root);
  if (!folder) return { ok: false, neden: "gecersiz" };
  const a = field as string;
  const k = topic as string;
  const identity = `${Date.now()}-${randomBytes(4).toString("hex")}`;
  const waiting = join(waitingRoot(root), identity);
  try {
    mkdirSync(waiting, { recursive: true });
    renameSync(folder, join(waiting, k));
  } catch {
    rmSync(waiting, { recursive: true, force: true });
    return { ok: false, neden: "hata" };
  }
  const record: Entry = { alan: a, konu: k, satirlar: [], zaman: Date.now() };
  try {
    record.satirlar = removeFromIndex(root, a, k);
  } finally {
    writeFileSync(join(waiting, "kayit.json"), JSON.stringify(record), "utf8");
  }
  return { ok: true, kimlik: identity };
}

function readRecord(waiting: string): Entry | null {
  try {
    const k = JSON.parse(readFileSync(join(waiting, "kayit.json"), "utf8")) as Entry;
    if (!validName(k.alan) || !validName(k.konu) || !Array.isArray(k.satirlar)) return null;
    return k;
  } catch {
    return null;
  }
}

export type UndoResult =
  { ok: true; alan: string; konu: string } | { ok: false; neden: "yok" | "dolu" | "hata" };

/** Bekleyen silmeyi geri alır: klasör yerine döner, INDEX satırı geri eklenir. */
export function undoDelete(identity: unknown, root: string | null = referenceRoot()): UndoResult {
  if (!root || typeof identity !== "string" || !IDENTITY.test(identity))
    return { ok: false, neden: "yok" };
  const waiting = join(waitingRoot(root), identity);
  const record = readRecord(waiting);
  if (!record || !existsSync(join(waiting, record.konu))) return { ok: false, neden: "yok" };
  const target = keyedResolve(root, "veri/referanslar", record.alan, record.konu);
  if (existsSync(target)) return { ok: false, neden: "dolu" };
  try {
    mkdirSync(dirname(target), { recursive: true });
    renameSync(join(waiting, record.konu), target);
    putBackInIndex(root, record);
    rmSync(waiting, { recursive: true, force: true });
  } catch {
    return { ok: false, neden: "hata" };
  }
  return { ok: true, alan: record.alan, konu: record.konu };
}

/**
 * Süresi dolan bekleyenleri Geri Dönüşüm Kutusu'na gönderir (yalnız `.silinen\<kimlik>\<konu>`).
 * `gonder` testte değiştirilebilir. Gönderilen sayısını döndürür.
 */
export async function sendPending(
  root: string | null = referenceRoot(),
  {
    sureMs: durationMs = UNDO_DURATION_MS,
    simdi: now = Date.now(),
    gonder: send = backToReturnSend,
  }: { sureMs?: number; simdi?: number; gonder?: (paths: string[]) => Promise<void> } = {},
): Promise<number> {
  if (!root) return 0;
  const field = waitingRoot(root);
  let ids: string[];
  try {
    ids = readdirSync(field).filter((k) => IDENTITY.test(k));
  } catch {
    return 0;
  }
  let number = 0;
  for (const identity of ids) {
    if (now - Number(identity.slice(0, 13)) < durationMs) continue;
    const waiting = join(field, identity);
    const record = readRecord(waiting);
    const folder = record ? join(waiting, record.konu) : null;
    try {
      if (folder && existsSync(folder) && statSync(folder).isDirectory()) {
        await send([folder]);
        number++;
      }
      rmSync(waiting, { recursive: true, force: true });
    } catch {
      /* bir sonraki turda yeniden denenir */
    }
  }
  return number;
}

let timer: ReturnType<typeof setTimeout> | undefined;

/** Bekleme süresi dolunca gönderimi sunucuda kendiliğinden çalıştırır. */
export function scheduleSend(root: string | null = referenceRoot()) {
  clearTimeout(timer);
  timer = setTimeout(() => void sendPending(root), UNDO_DURATION_MS + 1_000);
  timer.unref?.();
}
