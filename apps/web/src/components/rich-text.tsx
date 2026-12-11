// Ajan metinlerindeki en sık Markdown işaretlerini sade biçimde gösterir: **kalın**, `kod`, " - " maddeleri.
// HTML üretmez; React metni her zaman kaçışlı basar.
import { Fragment } from "react";
import { local } from "@/lib/language";

export function RichInline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith("**") && p.endsWith("**") && p.length > 4) {
          return (
            <strong key={i} className="text-foreground font-semibold">
              {p.slice(2, -2)}
            </strong>
          );
        }
        if (p.startsWith("`") && p.endsWith("`") && p.length > 2) {
          return (
            <code key={i} className="bg-muted rounded px-1 py-px font-mono text-[0.9em]">
              {p.slice(1, -1)}
            </code>
          );
        }
        return <Fragment key={i}>{p}</Fragment>;
      })}
    </>
  );
}

/** Metni maddelere böler: satır başı "- " veya satır içi " - **Etiket:**" kalıpları. */
export function splitBullets(text: string): { intro: string; items: string[] } {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  const lineItems = normalized.split("\n").filter((l) => /^\s*[-•*]\s+/.test(l));
  if (lineItems.length >= 2) {
    const intro = normalized
      .split("\n")
      .filter((l) => !/^\s*[-•*]\s+/.test(l))
      .join(" ")
      .trim();
    return { intro, items: lineItems.map((l) => l.replace(/^\s*[-•*]\s+/, "").trim()) };
  }
  const chunks = normalized.split(/\s+-\s+(?=\*\*)/).map((c) => c.trim());
  if (chunks.length >= 3) {
    // İlk parça da "**Etiket:**" ile başlıyorsa giriş değil, ilk maddedir.
    return chunks[0]!.startsWith("**")
      ? { intro: "", items: chunks }
      : { intro: chunks[0]!, items: chunks.slice(1) };
  }
  return { intro: normalized, items: [] };
}

export function RichText({ text, dropPrefix }: { text: string; dropPrefix?: string }) {
  let body = text.trim();
  if (
    dropPrefix &&
    body.toLocaleLowerCase(local()).startsWith(dropPrefix.toLocaleLowerCase(local()))
  ) {
    body = body.slice(dropPrefix.length).replace(/^[:\s-]+/, "");
  }
  const { intro, items } = splitBullets(body);
  return (
    <div className="flex flex-col gap-2">
      {intro && (
        <p>
          <RichInline text={intro} />
        </p>
      )}
      {items.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {items.map((item, i) => (
            <li key={i} className="flex gap-2.5">
              <span className="bg-subtle-foreground mt-2 size-1 shrink-0 rounded-full" />
              <span>
                <RichInline text={item} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
