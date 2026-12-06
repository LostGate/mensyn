// Yardımcı ajanın modeli (2026-11-11): Fable yardımcısı kartta ayrı nokta olarak görünür, normal
// yardımcı sayısına girmez. Kaynak alt ajanın kendi kaydı: `<oturum>/subagents/agent-<id>.meta.json`
// (Agent çağrısında `model` verildiyse "fable"), yoksa `.jsonl`'deki ilk asistan kaydının
// `message.model`'i ("claude-fable-5-1"; model verilmeyip ana oturumdan devralındığında da doğru).
import { closeSync, openSync, readFileSync, readSync } from "node:fs";

/** jsonl'in yalnız başı okunur: ilk asistan kaydı ilk birkaç satırdadır. */
const HEAD_BYTE = 64 * 1024;

const MODEL = /"model":"(claude-[^"]+)"/;

export const isFableModel = (model: string): boolean => /fable/i.test(model);

function head(path: string): string {
  let fd: number | undefined;
  try {
    fd = openSync(path, "r");
    const buf = Buffer.alloc(HEAD_BYTE);
    const n = readSync(fd, buf, 0, HEAD_BYTE, 0);
    return buf.toString("utf8", 0, n);
  } catch {
    return "";
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** Alt ajan kaydından okunan model; henüz yazılmadıysa null. */
export function helperModel(sessionPath: string, id: string): string | null {
  const root = `${sessionPath.replace(/\.jsonl$/i, "")}/subagents/agent-${id}`;
  try {
    const meta = JSON.parse(readFileSync(`${root}.meta.json`, "utf8")) as { model?: unknown };
    if (typeof meta.model === "string" && meta.model && meta.model !== "inherit") return meta.model;
  } catch {
    // meta yok ya da yarım yazılmış: jsonl'e bakılır
  }
  return MODEL.exec(head(`${root}.jsonl`))?.[1] ?? null;
}

/** Ajan kimliği → Fable mı; model bir kez bulununca önbellekte kalır (ajanın modeli değişmez). */
export class HelperModelFinder {
  private known = new Map<string, boolean>();

  isFable(sessionPath: string | null, id: string): boolean {
    const b = this.known.get(id);
    if (b !== undefined) return b;
    if (!sessionPath) return false;
    const model = helperModel(sessionPath, id);
    if (model === null) return false;
    const fable = isFableModel(model);
    if (this.known.size > 500) this.known.clear();
    this.known.set(id, fable);
    return fable;
  }
}
