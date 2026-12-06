// Beyin dosyalarının okunur hâli: başlıklar, paragraf, iç içe madde ve görev listesi, tablo, kod bloğu,
// alıntı, ayraç; satır içinde **kalın**, *eğik*, `kod`, bağlantı ve [[not]] bağlantısı (beyindeki dosyaya
// gider). Frontmatter üstte soluk etiket satırları. HTML üretmez; React metni her zaman kaçışlı basar.
"use client";

import { Fragment, useMemo } from "react";
import { cn } from "@/lib/utils";

/** `[[ad]]` ya da göreli `.md` bağlantısını beyindeki dosya kimliğine çevirir; bulunamazsa null. */
export type LinkResolver = (target: string) => string | null;

type Block =
  | { t: "h"; level: number; text: string }
  | { t: "p"; text: string }
  | { t: "lead"; text: string }
  | {
      t: "list";
      items: { depth: number; ordered: boolean; text: string; task?: boolean; done?: boolean }[];
    }
  | { t: "table"; rows: string[][] }
  | { t: "code"; lang: string; text: string }
  | { t: "quote"; text: string }
  | { t: "hr" };

const LIST = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/;

/** Tek satırlık YAML değeri: çift tırnakta `\"` ve `\\` kaçışları, tek tırnakta `''` açılır. */
export function yamlScalar(v: string): string {
  const s = v.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"'))
    return s.slice(1, -1).replace(/\\(["\\])/g, "$1");
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'"))
    return s.slice(1, -1).replace(/''/g, "'");
  return s;
}

export function splitFrontmatter(md: string): { meta: [string, string][]; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(md);
  if (!m) return { meta: [], body: md };
  const meta: [string, string][] = [];
  for (const line of m[1]!.split("\n")) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (kv && kv[2]) meta.push([kv[1]!, yamlScalar(kv[2])]);
  }
  return { meta, body: md.slice(m[0].length) };
}

export function parseBlocks(md: string): Block[] {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const s = lines[i]!;
    if (!s.trim()) {
      i++;
      continue;
    }
    const fence = /^\s*(```|~~~)\s*([\w+-]*)/.exec(s);
    if (fence) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith(fence[1]!)) code.push(lines[i++]!);
      i++;
      out.push({ t: "code", lang: fence[2] ?? "", text: code.join("\n") });
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(s);
    if (h) {
      out.push({ t: "h", level: h[1]!.length, text: h[2]! });
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(s)) {
      out.push({ t: "hr" });
      i++;
      continue;
    }
    if (s.trim().startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("|")) {
        const r = lines[i++]!.trim().replace(/^\||\|$/g, "");
        if (/^[\s:|-]+$/.test(r)) continue;
        rows.push(r.split(/(?<!\\)\|/).map((c) => c.trim()));
      }
      out.push({ t: "table", rows });
      continue;
    }
    if (LIST.test(s)) {
      const items: Extract<Block, { t: "list" }>["items"] = [];
      const base = LIST.exec(s)![1]!.length;
      while (i < lines.length && lines[i]!.trim()) {
        const m = LIST.exec(lines[i]!);
        if (m) {
          const depth = Math.min(4, Math.floor(Math.max(0, m[1]!.length - base) / 2));
          const task = /^\[([ xX])\]\s+(.*)$/.exec(m[3]!);
          items.push({
            depth,
            ordered: /\d/.test(m[2]!),
            text: task ? task[2]! : m[3]!,
            ...(task ? { task: true, done: task[1] !== " " } : {}),
          });
        } else if (items.length) items[items.length - 1]!.text += ` ${lines[i]!.trim()}`;
        i++;
      }
      out.push({ t: "list", items });
      continue;
    }
    if (s.startsWith(">")) {
      const q: string[] = [];
      while (i < lines.length && lines[i]!.startsWith(">"))
        q.push(lines[i++]!.replace(/^>\s?/, ""));
      out.push({ t: "quote", text: q.join(" ") });
      continue;
    }
    const p: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() &&
      !/^(#{1,6}\s|\s*```|\s*~~~|\||>)/.test(lines[i]!) &&
      !LIST.test(lines[i]!)
    )
      p.push(lines[i++]!.trim());
    out.push({ t: "p", text: p.join(" ") });
  }
  return out;
}

const INLINE =
  /(\[\[[^\]\n]+\]\]|\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)|https?:\/\/[^\s)<>]+|(?<![\w*])\*[^*\s][^*\n]*\*(?![\w*])|(?<![\w_])_[^_\s][^_\n]*_(?![\w_]))/g;

function Inline({
  text,
  resolve,
  onOpen,
}: {
  text: string;
  resolve: LinkResolver;
  onOpen: (id: string) => void;
}) {
  const parts = text.split(INLINE);
  return (
    <>
      {parts.map((p, i) => {
        if (!p) return null;
        if (p.startsWith("[[") && p.endsWith("]]")) {
          const [target, label] = p.slice(2, -2).split("|");
          const id = resolve(target!.trim());
          const shown = (label ?? target!).trim();
          return id ? (
            <button
              key={i}
              type="button"
              onClick={() => onOpen(id)}
              className="text-link decoration-link/30 hover:decoration-link rounded-sm underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-1"
            >
              {shown}
            </button>
          ) : (
            <span key={i} className="text-muted-foreground">
              {shown}
            </span>
          );
        }
        if (p.startsWith("**") && p.endsWith("**") && p.length > 4)
          return (
            <strong key={i} className="text-foreground font-semibold">
              <Inline text={p.slice(2, -2)} resolve={resolve} onOpen={onOpen} />
            </strong>
          );
        if (p.startsWith("`") && p.endsWith("`") && p.length > 2)
          return (
            <code
              key={i}
              className="bg-code-bg border-code-border rounded border px-1 py-0 font-mono text-[13px] [overflow-wrap:anywhere]"
            >
              {p.slice(1, -1)}
            </code>
          );
        if ((p.startsWith("*") && p.endsWith("*")) || (p.startsWith("_") && p.endsWith("_")))
          return <em key={i}>{p.slice(1, -1)}</em>;
        const md = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(p);
        const href = md?.[2] ?? (/^https?:\/\//.test(p) ? p.replace(/[.,;:]+$/, "") : null);
        if (href) {
          const label = md?.[1] ?? href;
          if (/^https?:\/\//.test(href))
            return (
              <Fragment key={i}>
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer"
                  className="text-link decoration-link/30 hover:decoration-link underline underline-offset-2 [overflow-wrap:anywhere]"
                >
                  {label}
                </a>
                {!md && p.slice(href.length)}
              </Fragment>
            );
          const id = resolve(href.replace(/#.*$/, ""));
          return id ? (
            <button
              key={i}
              type="button"
              onClick={() => onOpen(id)}
              className="text-link decoration-link/30 hover:decoration-link rounded-sm underline underline-offset-2"
            >
              {label}
            </button>
          ) : (
            <span key={i}>{label}</span>
          );
        }
        return <Fragment key={i}>{p}</Fragment>;
      })}
    </>
  );
}

export function BrainMarkdown({
  text,
  resolve,
  onOpen,
  title,
  className,
}: {
  text: string;
  resolve: LinkResolver;
  onOpen: (id: string) => void;
  /** Metin `# ` başlığıyla başlamıyorsa üstte gösterilecek başlık (ör. dersler). */
  title?: string;
  className?: string;
}) {
  const { meta, blocks } = useMemo(() => {
    const f = splitFrontmatter(text.replace(/\r\n/g, "\n"));
    // `name` kısa kimlik (slug) olduğu için gösterilmez; `description` başlığın altında giriş cümlesi.
    const lead = f.meta.find(([k]) => k === "description")?.[1] ?? null;
    const meta = f.meta.filter(([k]) => k !== "name" && k !== "description");
    let blocks = parseBlocks(f.body);
    if (title && !(blocks[0]?.t === "h" && blocks[0].level === 1))
      blocks = [{ t: "h", level: 1, text: title }, ...blocks];
    // Giriş cümlesi ilk başlığın hemen altına girer.
    if (lead) {
      const at = blocks[0]?.t === "h" && blocks[0].level === 1 ? 1 : 0;
      blocks = [...blocks.slice(0, at), { t: "lead", text: lead }, ...blocks.slice(at)];
    }
    return { meta, blocks };
  }, [text, title]);
  const L = (s: string) => <Inline text={s} resolve={resolve} onOpen={onOpen} />;
  return (
    <div
      data-beyin-md
      className={cn(
        "text-foreground-soft text-[15px] leading-[1.65] [overflow-wrap:anywhere]",
        className,
      )}
    >
      {meta.length > 0 && (
        <dl className="border-border-soft mb-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 border-b pb-4 text-[13px] leading-5">
          {meta.map(([k, v]) => (
            <Fragment key={k}>
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="text-foreground-soft min-w-0">{v}</dd>
            </Fragment>
          ))}
        </dl>
      )}
      {blocks.map((b, i) => {
        switch (b.t) {
          case "h": {
            const cls =
              b.level === 1
                ? "text-foreground font-serif text-[28px] leading-9 font-medium tracking-[-0.01em] mb-4 mt-2 first:mt-0"
                : b.level === 2
                  ? "text-foreground text-[19px] leading-7 font-semibold tracking-[-0.01em] mt-8 mb-2 first:mt-0"
                  : b.level === 3
                    ? "text-foreground text-[16px] leading-6 font-semibold mt-6 mb-2 first:mt-0"
                    : "text-foreground text-[15px] leading-6 font-semibold mt-4 mb-1 first:mt-0";
            const Tag = `h${Math.min(b.level + 1, 6)}` as "h2";
            return (
              <Tag key={i} className={cls}>
                {L(b.text)}
              </Tag>
            );
          }
          case "p":
            return (
              <p key={i} className="my-3 first:mt-0">
                {L(b.text)}
              </p>
            );
          case "lead":
            return (
              <p key={i} className="text-muted-foreground -mt-2 mb-6 text-[15px] leading-6">
                {L(b.text)}
              </p>
            );
          case "list":
            return (
              <ul key={i} className="my-3 flex flex-col gap-1 first:mt-0">
                {b.items.map((it, j) => {
                  const n = b.items
                    .slice(0, j + 1)
                    .filter((x) => x.depth === it.depth && x.ordered).length;
                  return (
                    <li
                      key={j}
                      className="flex gap-3"
                      style={{ paddingLeft: `${it.depth * 20}px` }}
                    >
                      {it.task ? (
                        <span aria-hidden className="flex h-[1.65em] shrink-0 items-center">
                          <span
                            className={cn(
                              "flex size-4 items-center justify-center rounded border text-[12px] leading-none",
                              it.done
                                ? "bg-foreground-soft border-foreground-soft text-background"
                                : "border-border-strong",
                            )}
                          >
                            {it.done ? "✓" : ""}
                          </span>
                        </span>
                      ) : it.ordered ? (
                        <span className="text-muted-foreground min-w-4 shrink-0 text-right tabular-nums">
                          {n}.
                        </span>
                      ) : (
                        <span aria-hidden className="flex h-[1.65em] shrink-0 items-center">
                          <span className="bg-subtle-foreground size-1.5 rounded-full" />
                        </span>
                      )}
                      <span
                        className={cn(
                          "min-w-0 flex-1",
                          it.done && "text-muted-foreground line-through decoration-1",
                        )}
                      >
                        {L(it.text)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            );
          case "table":
            return (
              <div key={i} className="border-border-soft my-4 overflow-x-auto rounded-lg border">
                <table className="w-full border-collapse text-[13px] leading-5">
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr
                        key={j}
                        className={cn(
                          "border-border-soft border-b last:border-b-0",
                          j === 0 && "bg-muted/60",
                        )}
                      >
                        {r.map((c, k) => {
                          const Cell = j === 0 ? "th" : "td";
                          return (
                            <Cell
                              key={k}
                              className={cn(
                                "min-w-[7.5rem] px-3 py-2 text-left align-top",
                                j === 0 && "text-foreground font-medium",
                              )}
                            >
                              {L(c)}
                            </Cell>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "code":
            return (
              <div
                key={i}
                className="bg-code-bg border-code-border my-4 overflow-hidden rounded-lg border"
              >
                {b.lang && (
                  <div className="text-muted-foreground border-code-border border-b px-3 py-1 font-mono text-[12px] leading-5">
                    {b.lang}
                  </div>
                )}
                <pre className="overflow-x-auto px-3 py-3 font-mono text-[12px] leading-[1.6]">
                  {b.text}
                </pre>
              </div>
            );
          case "quote":
            return (
              <blockquote
                key={i}
                className="border-border-strong text-muted-foreground my-4 border-l-2 pl-4"
              >
                {L(b.text)}
              </blockquote>
            );
          case "hr":
            return <hr key={i} className="border-border-soft my-6" />;
        }
      })}
    </div>
  );
}
