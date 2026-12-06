// NEDEN/TARIF için sade Markdown: başlık, paragraf, madde, numaralı liste, tablo, kod bloğu, alıntı;
// satır içinde **kalın**, `kod` ve bağlantı. HTML üretmez; React metni her zaman kaçışlı basar.
import { Fragment } from "react";
import { cn } from "@/lib/utils";

function Line({ text }: { text: string }) {
  const parts = text.split(
    /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s)<>]+)/g,
  );
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith("**") && p.endsWith("**") && p.length > 4)
          return (
            <strong key={i} className="text-foreground font-semibold">
              {p.slice(2, -2)}
            </strong>
          );
        if (p.startsWith("`") && p.endsWith("`") && p.length > 2)
          return (
            <code key={i} className="bg-muted rounded px-1 py-px font-mono text-[0.88em]">
              {p.slice(1, -1)}
            </code>
          );
        const md = p.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
        const url = md?.[2] ?? (/^https?:\/\//.test(p) ? p.replace(/[.,;]+$/, "") : null);
        if (url)
          return (
            <Fragment key={i}>
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="text-foreground underline decoration-[var(--border)] underline-offset-2 hover:decoration-current [overflow-wrap:anywhere]"
              >
                {md?.[1] ?? url}
              </a>
              {!md && p.slice(url.length)}
            </Fragment>
          );
        return <Fragment key={i}>{p}</Fragment>;
      })}
    </>
  );
}

type Block =
  | { tur: "baslik"; seviye: number; metin: string }
  | { tur: "paragraf"; metin: string }
  | { tur: "liste"; ordered: boolean; ogeler: string[] }
  | { tur: "tablo"; satirlar: string[][] }
  | { tur: "kod"; metin: string }
  | { tur: "alinti"; metin: string };

export function separateToBlocks(md: string): Block[] {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const s = lines[i]!;
    if (!s.trim()) {
      i++;
      continue;
    }
    if (s.trim().startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith("```"))
        code.push(lines[i++]!);
      i++;
      blocks.push({ tur: "kod", metin: code.join("\n") });
      continue;
    }
    const b = s.match(/^(#{1,6})\s+(.*)$/);
    if (b) {
      blocks.push({ tur: "baslik", seviye: b[1]!.length, metin: b[2]!.trim() });
      i++;
      continue;
    }
    if (s.trim().startsWith("|")) {
      const table: string[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("|")) {
        const h = lines[i++]!.trim().replace(/^\||\|$/g, "");
        if (/^[\s:|-]+$/.test(h)) continue;
        table.push(h.split("|").map((c) => c.trim()));
      }
      blocks.push({ tur: "tablo", satirlar: table });
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(s)) {
      const ordered = /^\s*\d+[.)]\s+/.test(s);
      const items: string[] = [];
      while (i < lines.length && lines[i]!.trim()) {
        const o = lines[i]!;
        if (/^\s*([-*•]|\d+[.)])\s+/.test(o)) items.push(o.replace(/^\s*([-*•]|\d+[.)])\s+/, ""));
        else if (items.length) items[items.length - 1] += " " + o.trim();
        i++;
      }
      blocks.push({ tur: "liste", ordered, ogeler: items });
      continue;
    }
    if (s.startsWith(">")) {
      const a: string[] = [];
      while (i < lines.length && lines[i]!.startsWith(">"))
        a.push(lines[i++]!.replace(/^>\s?/, ""));
      blocks.push({ tur: "alinti", metin: a.join(" ") });
      continue;
    }
    const p: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() &&
      !/^(#{1,6}\s|```|\||>|\s*([-*•]|\d+[.)])\s)/.test(lines[i]!)
    )
      p.push(lines[i++]!.trim());
    blocks.push({ tur: "paragraf", metin: p.join(" ") });
  }
  return blocks;
}

export function ShowMd({
  metin: text,
  skipTitle = false,
  className,
}: {
  metin: string;
  /** Dosyanın ilk "# Başlık" satırı sayfada zaten varsa gösterme. */
  skipTitle?: boolean;
  className?: string;
}) {
  let blocks = separateToBlocks(text);
  if (skipTitle && blocks[0]?.tur === "baslik" && blocks[0].seviye === 1)
    blocks = blocks.slice(1);
  return (
    <div
      className={cn(
        "text-foreground-soft flex flex-col gap-3 text-[14px] leading-relaxed",
        className,
      )}
    >
      {blocks.map((b, i) => {
        switch (b.tur) {
          case "baslik":
            return (
              <h3
                key={i}
                className={cn(
                  "text-foreground font-semibold tracking-tight",
                  b.seviye <= 2 ? "mt-2 text-[16px]" : "mt-1 text-[14px]",
                )}
              >
                <Line text={b.metin} />
              </h3>
            );
          case "paragraf":
            return (
              <p key={i} className="[overflow-wrap:anywhere]">
                <Line text={b.metin} />
              </p>
            );
          case "liste": {
            const Label = b.ordered ? "ol" : "ul";
            return (
              <Label
                key={i}
                className={cn(
                  "flex flex-col gap-1.5 pl-5 [overflow-wrap:anywhere]",
                  b.ordered ? "list-decimal" : "marker:text-subtle-foreground list-disc",
                )}
              >
                {b.ogeler.map((o, j) => (
                  <li key={j} className="pl-1">
                    <Line text={o} />
                  </li>
                ))}
              </Label>
            );
          }
          case "tablo":
            return (
              <div key={i} className="overflow-x-auto rounded-lg border">
                <table className="w-full border-collapse text-[13px]">
                  <tbody>
                    {b.satirlar.map((r, j) => (
                      <tr
                        key={j}
                        className={cn("border-b last:border-b-0", j === 0 && "bg-muted/50")}
                      >
                        {r.map((c, k) => {
                          const Cell = j === 0 ? "th" : "td";
                          return (
                            <Cell
                              key={k}
                              className={cn(
                                "px-3 py-2 text-left align-top",
                                j === 0 && "text-foreground font-medium",
                              )}
                            >
                              <Line text={c} />
                            </Cell>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "kod":
            return (
              <pre
                key={i}
                className="bg-muted overflow-x-auto rounded-lg px-3 py-2.5 font-mono text-[12px] leading-relaxed"
              >
                {b.metin}
              </pre>
            );
          case "alinti":
            return (
              <blockquote key={i} className="border-l-2 pl-3 italic">
                <Line text={b.metin} />
              </blockquote>
            );
        }
      })}
    </div>
  );
}
