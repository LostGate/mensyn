// Araç adımlarının Claude Desktop biçimi (ölçüldü: olcum.md "Araç adımı özeti / listesi"): grubun
// tek satırlık özeti ("2 dosya düzenlendi, 1 komut çalıştırıldı +12 −7"), her satırda ikincil fiil,
// birincil hedef (dosya adı) ve düzenlemede +n −n. Saf; girdi öğenin `ayrinti` alanındaki JSON'dur.
import type { ChatItem } from "@workspace/shared";
import { lineDifference } from "./diff";
import { toolText } from "./strings-lib";

export { lineDifference as satirFarki };

export type ToolItem = Extract<ChatItem, { kind: "arac" }>;

// Eski kayıtlar Türkçe ayırıcıyla saklı; yeni kayıtlar İngilizce gelir. İkisi de tanınır.
const RESULT_DIVIDER = /\n\n— (?:sonuç|result) —\n/;

const EDIT = new Set(["Edit", "Write", "NotebookEdit", "MultiEdit"]);
const COMMAND = new Set(["Bash", "PowerShell"]);
const SEARCH = new Set(["Glob", "Grep", "WebSearch"]);

/** Öğenin ayrıntısından araç girdisi (JSON) ve sonuç metni; kesik/bozuk JSON'da girdi yok. */
export function toolParts(tool: ToolItem): {
  input: Record<string, unknown> | null;
  sonuc: string | null;
} {
  const raw = tool.detail ?? "";
  const divider = RESULT_DIVIDER.exec(raw);
  const i = divider ? divider.index : -1;
  const inputText = i < 0 ? raw : raw.slice(0, i);
  const result = i < 0 ? null : raw.slice(i + divider![0].length);
  try {
    const g: unknown = JSON.parse(inputText);
    return { input: g && typeof g === "object" ? (g as Record<string, unknown>) : null, sonuc: result };
  } catch {
    return { input: null, sonuc: result };
  }
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const fileName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/** Satır başındaki ikincil fiil; komutta yok (açıklama satırın kendisi). */
export function toolVerb(name: string): string {
  if (name === "Read") return toolText.read;
  if (name === "Write") return toolText.written;
  if (EDIT.has(name)) return toolText.edited;
  if (name === "Glob" || name === "Grep") return toolText.searched;
  if (name === "WebSearch") return toolText.searchedOnWeb;
  if (name === "WebFetch") return toolText.pageRead;
  if (name === "SendMessage") return toolText.mesaj;
  if (name === "Agent" || name === "Task") return toolText.subTask;
  if (name === "Skill") return toolText.beceri;
  if (COMMAND.has(name)) return "";
  return name;
}

/** Satırın birincil kısmı: dosya işinde dosya adı, diğerlerinde tek satır özet. */
export function toolTarget(tool: ToolItem): string {
  if (tool.name === "Read" || EDIT.has(tool.name)) return fileName(tool.summary);
  return tool.summary;
}

/** Komut satırları: çalıştırılan komut (ayrıntı kutusunda "$ " ile gösterilir). */
export function toolCommand(tool: ToolItem): string | null {
  if (!COMMAND.has(tool.name)) return null;
  const command = str(toolParts(tool).input?.command);
  return command || null;
}

const lines = (s: string) => (s === "" ? [] : s.replace(/\r\n/g, "\n").split("\n"));

/** Düzenleme araçlarında +n −n; hesaplanamazsa null. */
export function toolLineCount(tool: ToolItem): { add: number; del: number } | null {
  if (!EDIT.has(tool.name)) return null;
  const g = toolParts(tool).input;
  if (!g) return null;
  if (tool.name === "Write") return { add: lines(str(g.content)).length, del: 0 };
  if (tool.name === "MultiEdit" && Array.isArray(g.edits)) {
    return (g.edits as Record<string, unknown>[]).reduce<{ add: number; del: number }>(
      (t, e) => {
        const f = lineDifference(str(e.old_string), str(e.new_string));
        return { add: t.add + f.add, del: t.del + f.del };
      },
      { add: 0, del: 0 },
    );
  }
  if (tool.name === "Edit") return lineDifference(str(g.old_string), str(g.new_string));
  return null;
}

/** Grubun özeti: "2 dosya düzenlendi, 1 dosya okundu, 3 komut çalıştırıldı" ve toplam +/−. */
export function groupSummary(tools: ToolItem[]): {
  metin: string;
  add: number;
  del: number;
} {
  const edited = new Set<string>();
  const read = new Set<string>();
  let command = 0;
  let search = 0;
  let other = 0;
  let add = 0;
  let del = 0;
  let failed = 0;
  for (const a of tools) {
    // Reddedilen ya da hata veren araç yapılmış iş sayılmaz.
    if (a.error) failed++;
    else if (EDIT.has(a.name)) {
      edited.add(a.summary);
      const s = toolLineCount(a);
      if (s) {
        add += s.add;
        del += s.del;
      }
    } else if (a.name === "Read") read.add(a.summary);
    else if (COMMAND.has(a.name)) command++;
    else if (SEARCH.has(a.name)) search++;
    else other++;
  }
  const parts = [
    edited.size && toolText.fileEdited(edited.size),
    read.size && toolText.fileRead(read.size),
    command && toolText.commandRan(command),
    search && toolText.searchDone(search),
    other && toolText.toolUsed(other),
    failed && toolText.toolFailed(failed),
  ].filter(Boolean);
  return { metin: parts.join(", "), add, del };
}
