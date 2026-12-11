// Çalışma adımlarının metni (saf): süren adım şimdiki zamanla ("Okuyor"), biten geçmiş zamanla
// ("Okudu"); grubun tek satırlık özeti ("3 dosya okudu, 2 komut çalıştırdı").
import { toolTarget, toolParts, toolLineCount } from "@/lib/tool-steps";
import { chatExtraText } from "@/lib/strings-extra";
import type { StepItem } from "./timeline";

type Tool = Extract<StepItem, { kind: "arac" }>;
export type StepType =
  | "oku"
  | "yaz"
  | "duzenle"
  | "ara"
  | "web-ara"
  | "web-oku"
  | "komut"
  | "mesaj"
  | "gorev"
  | "beceri"
  | "dusun"
  | "diger";

const TYPE: Record<string, StepType> = {
  Read: "oku",
  Write: "yaz",
  Edit: "duzenle",
  MultiEdit: "duzenle",
  NotebookEdit: "duzenle",
  Glob: "ara",
  Grep: "ara",
  WebSearch: "web-ara",
  WebFetch: "web-oku",
  Bash: "komut",
  PowerShell: "komut",
  SendMessage: "mesaj",
  Agent: "gorev",
  Task: "gorev",
  Skill: "beceri",
};

export const stepType = (a: StepItem): StepType =>
  a.kind === "dusunme" ? "dusun" : (TYPE[a.name] ?? "diger");

/** Araç sonucu geldi mi (ayrıntıda sonuç bölümü var). */
export const toolDone = (a: Tool) => toolParts(a).sonuc !== null;

/** Adım sürüyor mu: düşünme bitmediyse; araç, grup canlıyken son adımsa ve sonucu gelmediyse. */
export function stepOngoing(a: StepItem, liveLast: boolean): boolean {
  if (a.kind === "dusunme") return a.done === false;
  return liveLast && !toolDone(a) && !a.error;
}

export function stepText(a: StepItem, inProgress: boolean): { verb: string; hedef: string } {
  const type = stepType(a);
  const verb = chatExtraText.verb[type]![inProgress ? 1 : 0]!;
  if (a.kind === "dusunme") {
    const seconds =
      a.seconds !== undefined && !inProgress
        ? chatExtraText.saniye(Math.max(1, Math.round(a.seconds)))
        : "";
    return { verb, hedef: seconds };
  }
  return {
    verb,
    hedef: type === "diger" ? `${a.name}${a.summary ? ` · ${a.summary}` : ""}` : toolTarget(a),
  };
}

/** Sonuç metnindeki site adları (arama satırındaki üst üste simgeler için), en çok `n` tane. */
export function resultSites(a: Tool, n = 3): { sites: string[]; toplam: number } {
  const result = toolParts(a).sonuc ?? "";
  const all = new Set<string>();
  for (const m of result.matchAll(/https?:\/\/([^\s/"')\]]+)/g))
    all.add(m[1]!.replace(/^www\./, ""));
  return { sites: [...all].slice(0, n), toplam: all.size };
}

const numbered = (n: number, write: (n: number) => string) => (n > 0 ? write(n) : null);

/** Grubun tek satırlık özeti ve toplam satır farkı. */
export function workSummary(steps: StepItem[]): { metin: string; add: number; del: number } {
  const count: Partial<Record<StepType, number>> = {};
  const read = new Set<string>();
  const edited = new Set<string>();
  let add = 0;
  let del = 0;
  let failed = 0;
  for (const a of steps) {
    // Reddedilen ya da hata veren araç yapılmış iş sayılmaz; özet sonunda ayrı görünür.
    if (a.kind === "arac" && a.error) {
      failed++;
      continue;
    }
    const t = stepType(a);
    count[t] = (count[t] ?? 0) + 1;
    if (a.kind !== "arac") continue;
    if (t === "oku") read.add(a.summary);
    if (t === "duzenle" || t === "yaz") {
      edited.add(a.summary);
      const s = toolLineCount(a);
      if (s) {
        add += s.add;
        del += s.del;
      }
    }
  }
  const o = chatExtraText.ozet;
  const pieces = [
    numbered(edited.size, o.edited),
    numbered(read.size, o.read),
    numbered(count.komut ?? 0, o.komut),
    numbered(count.ara ?? 0, o.arama),
    count["web-ara"] ? o.webSearched : null,
    numbered(count["web-oku"] ?? 0, o.sayfa),
    count.mesaj ? o.teamWrote : null,
    numbered(count.gorev ?? 0, o.subTask),
    count.beceri ? o.beceri : null,
    numbered(count.diger ?? 0, o.arac),
    numbered(failed, o.failed),
  ].filter((p): p is string => p !== null);
  if (pieces.length === 0) return { metin: o.thought, add, del };
  return { metin: o.buyuk(pieces.join(", ")), add, del };
}
