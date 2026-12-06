// Fark görünümü (Claude Desktop kalıbı, ölçüldü: olcum.md renkler/07): tam genişlik satır zeminleri;
// silinen satır kırmızımsı zemin + taralı sol şerit, eklenen yeşilimsi zemin + 6 px yeşil şerit,
// eşleşen satırda değişen kısım koyu yeşil vurgulu. 13 px mono, satır aralığı 19 px.
import { diffLines, lineDifference, type DiffLine } from "@/lib/diff";
import { cn } from "@/lib/utils";

function Line({ s }: { s: DiffLine }) {
  return (
    <div
      className={cn(
        "relative min-h-[19px] pr-3 pl-4 whitespace-pre-wrap",
        s.tur === "ekle" && "bg-diff-add-bg",
        s.tur === "sil" && "bg-diff-del-bg",
        s.tur === "ayni" && "text-muted-foreground",
      )}
    >
      {s.tur !== "ayni" && (
        <span
          aria-hidden
          className={cn(
            "absolute inset-y-0 left-0 w-1.5",
            s.tur === "ekle"
              ? "bg-diff-serit"
              : "bg-[repeating-linear-gradient(135deg,var(--diff-del)_0_2px,transparent_2px_4px)]",
          )}
        />
      )}
      <span className="sr-only">{s.tur === "ekle" ? "+" : s.tur === "sil" ? "−" : " "}</span>
      {s.emphasis ? (
        <>
          {s.metin.slice(0, s.emphasis[0])}
          <span className={s.tur === "ekle" ? "bg-diff-add-word" : "bg-diff-del/25"}>
            {s.metin.slice(s.emphasis[0], s.emphasis[1])}
          </span>
          {s.metin.slice(s.emphasis[1])}
        </>
      ) : (
        s.metin || " "
      )}
    </div>
  );
}

/** `dosya` verilirse üstte başlık satırı: dosya adı, soluk klasör yolu ve +eklenen −silinen sayacı. */
export function DiffView({
  eski: old,
  yeni: newValue,
  dosya: file,
  tam = false,
}: {
  eski: string;
  yeni: string;
  dosya?: string;
  /** Yükseklik sınırı yok (sayfa kayar; beyin geçmişi). */
  tam?: boolean;
}) {
  const lines = diffLines(old, newValue);
  const path = file?.replaceAll("\\", "/") ?? "";
  const cutting = path.lastIndexOf("/");
  const number = file ? lineDifference(old, newValue) : null;
  return (
    <div
      data-fark
      className="border-border-soft text-foreground overflow-hidden rounded-lg border font-(family-name:--font-geist-mono) text-[13px] leading-[19px]"
    >
      {file && number && (
        <div className="border-border-soft bg-muted/50 flex h-8 items-center gap-2 border-b px-3 font-sans text-[13px] leading-5">
          <span className="text-foreground shrink-0 font-medium">{path.slice(cutting + 1)}</span>
          {/* Uzun yolda baş kısım kesilir: dosyaya yakın klasörler görünür kalır. */}
          <span dir="rtl" className="text-muted-foreground min-w-0 flex-1 truncate text-left">
            <bdi>{cutting > 0 ? path.slice(0, cutting) : ""}</bdi>
          </span>
          <span className="shrink-0 tabular-nums">
            {number.add > 0 && <span className="text-diff-add">+{number.add}</span>}
            {number.add > 0 && number.del > 0 && " "}
            {number.del > 0 && <span className="text-diff-del">−{number.del}</span>}
          </span>
        </div>
      )}
      <div className={cn("overflow-auto py-1", !tam && "max-h-96")}>
        {lines.map((s, i) => (
          <Line key={i} s={s} />
        ))}
      </div>
    </div>
  );
}
