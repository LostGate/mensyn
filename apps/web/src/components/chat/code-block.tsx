"use client";

// Kod bloğu (galeri 09): açık temada da koyu zemin; üst şeritte solda dil adı, sağda daralt,
// panelde aç ve kopyala. Gövde en çok 384 px, kendi içinde iki yönde kayar: uzun kod sohbeti
// aşağı itmez, uzun satır sohbeti genişletmez. Sözdizimi renkleri lib/sozdizimi.ts jetonlarından.
import { Check, ChevronDown, ChevronUp, Copy, PanelRight } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { tokenize, type Token } from "@/lib/syntax";
import { texts } from "@/lib/strings";
import { chatExtraText } from "@/lib/strings-extra";
import { useSidePanel } from "./side-panel-context";

/** Renklendirme büyük çıktılarda pahalı olmasın: bu boyutun üstü düz yazı. */
const COLOR_MAX = 20_000;
/** Bu satır sayısından uzun blokta "Panelde aç" görünür. */
const PANEL_ROW = 16;

const LANGUAGE_NAME: Record<string, string> = {
  js: "javascript",
  ts: "typescript",
  py: "python",
  sh: "bash",
  shell: "bash",
  ps1: "powershell",
  yml: "yaml",
  md: "markdown",
};
export const languageName = (language: string | undefined) => {
  const d = (language ?? "").toLowerCase();
  return LANGUAGE_NAME[d] ?? (d || "kod");
};

/** Jetonları renk sınıflarıyla basar (sohbet bloğu ve yan panel ortak). */
export function coloredCode(code: string): ReactNode {
  const tokens: Token[] =
    code.length > COLOR_MAX ? [{ tur: "metin", metin: code }] : tokenize(code);
  return tokens.map((j, i) =>
    j.tur === "metin" ? (
      j.metin
    ) : (
      <span key={i} className={`s-j-${j.tur}`}>
        {j.metin}
      </span>
    ),
  );
}

function CopyCode({ metin: text }: { metin: string }) {
  const [copied, setCopied] = useState(false);
  const t = texts.sohbet;
  return (
    <button
      type="button"
      className="s-kod-dugme"
      aria-label={copied ? t.copied : t.copy}
      title={copied ? t.copied : t.copy}
      onClick={() => {
        navigator.clipboard
          .writeText(text)
          .then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          })
          .catch(() => {
            // pano izni yok: sessizce geç
          });
      }}
    >
      {/* Yalnız simge; kopyalanınca kısa süre onay işareti. */}
      {copied ? (
        <Check className="size-3.5" aria-hidden />
      ) : (
        <Copy className="size-3.5" aria-hidden />
      )}
    </button>
  );
}

export const CodeBlock = memo(function CodeBlock({
  kod: code,
  dil: language,
  flowing = false,
}: {
  kod: string;
  dil?: string;
  /** Blok hâlâ yazılıyor: gövde kendi içinde en alta yapışık kalır. */
  flowing?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const panel = useSidePanel();
  const preRef = useRef<HTMLPreElement>(null);
  const colored = useMemo(() => coloredCode(code), [code]);
  const line = useMemo(() => code.split("\n").length, [code]);
  const name = languageName(language);

  useEffect(() => {
    const el = preRef.current;
    if (flowing && el) el.scrollTop = el.scrollHeight;
  }, [flowing, code]);

  return (
    <div className="s-kod" data-kod-blogu data-dil={language || undefined} data-acik={open}>
      <div className="s-kod-serit">
        <span className="s-kod-dil">{name}</span>
        {!open && <span className="shrink-0 tabular-nums">{chatExtraText.lineLabel(line)}</span>}
        <span className="ml-auto flex shrink-0 items-center gap-1">
          <button
            type="button"
            className="s-kod-dugme"
            aria-expanded={open}
            aria-label={open ? chatExtraText.narrow : chatExtraText.widen}
            title={open ? chatExtraText.narrow : chatExtraText.widen}
            onClick={() => setOpen((a) => !a)}
          >
            {open ? (
              <ChevronUp className="size-3.5" aria-hidden />
            ) : (
              <ChevronDown className="size-3.5" aria-hidden />
            )}
          </button>
          {panel && line > PANEL_ROW && !flowing && (
            <button
              type="button"
              className="s-kod-dugme"
              aria-label={chatExtraText.inPanel}
              title={chatExtraText.inPanel}
              onClick={() => panel.ac({ tur: "kod", baslik: name, dil: name, kod: code })}
            >
              <PanelRight className="size-3.5" aria-hidden />
            </button>
          )}
          <CopyCode metin={code} />
        </span>
      </div>
      {open && (
        <pre ref={preRef} tabIndex={0}>
          {colored}
        </pre>
      )}
    </div>
  );
});
