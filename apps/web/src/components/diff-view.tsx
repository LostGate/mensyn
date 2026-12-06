// Değişiklik görünümleri: dosya satır istatistiği ve birleşik diff (hafıza değişikliği).
import { FileText } from "lucide-react";
import { parseDiffStat } from "@/lib/format";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";

export function DiffStat({ stat, files }: { stat: string | null; files: string[] }) {
  const parsed = parseDiffStat(stat);
  const rows = parsed.files.filter((f) => !/^\.(memory|hafiza)\//.test(f.file));
  const extra = files.filter((f) => !rows.some((r) => r.file.endsWith(f) || f.endsWith(r.file)));
  if (rows.length === 0 && extra.length === 0) {
    return <p className="text-muted-foreground text-sm">{texts.onay.degisiklikYok}</p>;
  }
  const max = Math.max(1, ...rows.map((r) => r.changes));
  return (
    <ul className="flex flex-col gap-1.5">
      {rows.map((r) => (
        <li key={r.file} className="flex items-center gap-3 text-sm">
          <FileText className="text-subtle-foreground size-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{r.file}</span>
          {r.binary ? (
            <span className="text-subtle-foreground text-xs">ikili</span>
          ) : (
            <>
              <span className="w-24 text-right text-xs tabular-nums">
                <span className="text-diff-add">+{r.plus}</span>{" "}
                <span className="text-diff-del">−{r.minus}</span>
              </span>
              <span className="bg-muted flex h-1.5 w-20 overflow-hidden rounded-full" aria-hidden>
                <span
                  className="bg-diff-add h-full"
                  style={{ width: `${(r.plus / max) * 100}%` }}
                />
                <span
                  className="bg-diff-del h-full"
                  style={{ width: `${(r.minus / max) * 100}%` }}
                />
              </span>
            </>
          )}
        </li>
      ))}
      {extra.map((f) => (
        <li key={f} className="flex items-center gap-3 text-sm">
          <FileText className="text-subtle-foreground size-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1 truncate font-mono text-[13px]">{f}</span>
        </li>
      ))}
    </ul>
  );
}

/** Birleşik diff: dosya başlıkları, eklenen/silinen satırlar renkli; index/---/+++ satırları gizli. */
export function UnifiedDiff({ diff }: { diff: string }) {
  const lines = diff.split(/\r?\n/);
  return (
    <div className="rounded-input bg-muted/60 overflow-x-auto py-2 font-mono text-[13px] leading-relaxed">
      {lines.map((line, i) => {
        if (line.startsWith("diff --git")) {
          const file = line.split(" b/")[1] ?? line;
          return (
            <div
              key={i}
              className="text-foreground px-4 pt-3 pb-1 font-sans text-xs font-semibold first:pt-1"
            >
              {file}
            </div>
          );
        }
        if (/^(index |--- |\+\+\+ |new file mode|deleted file mode)/.test(line)) return null;
        if (line.startsWith("@@")) {
          return (
            <div key={i} className="text-subtle-foreground px-4 py-0.5">
              ⋯
            </div>
          );
        }
        const add = line.startsWith("+");
        const del = line.startsWith("-");
        return (
          <div
            key={i}
            className={cn(
              "px-4 whitespace-pre",
              add && "bg-diff-add/10 text-diff-add",
              del && "bg-diff-del/10 text-diff-del",
              !add && !del && "text-muted-foreground",
            )}
          >
            {line || " "}
          </div>
        );
      })}
    </div>
  );
}

export function diffCounts(diff: string): { add: number; del: number } {
  let add = 0;
  let del = 0;
  for (const l of diff.split(/\r?\n/)) {
    if (l.startsWith("+") && !l.startsWith("+++")) add++;
    else if (l.startsWith("-") && !l.startsWith("---")) del++;
  }
  return { add, del };
}
