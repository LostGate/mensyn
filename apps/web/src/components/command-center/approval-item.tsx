"use client";

// Gelen kutusunda onay kartı öğesi (2026-12-06): açmadan neyin onaylandığı anlaşılsın diye başlık (en çok
// iki satır), kartın açıklaması (üç satır, taşarsa "devamı"), ana görselin küçük resimleri (ilk üçü),
// kim teslim etti · dal · değişen dosya sayısı ve öğenin üstünde Onayla / Düzelt / Reddet. Öğeye ya da
// küçük resme tıklanınca kartın tamamı aynı sayfada panelde açılır (card-drawer.tsx).
import { ArrowUpRight, Check, CornerDownLeft, Globe, PencilLine, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ChangeSummary } from "@/components/approvals/card-detail-view";
import { useRoleName } from "@/components/first-setup";
import type { ApprovalCardView, IncomingItem } from "@/lib/command-center-types";
import { local } from "@/lib/language";
import { commandCenterTexts, texts } from "@/lib/strings";
import { shortDuration } from "./parts";

const t = commandCenterTexts;
const THUMB_MAX = 3;

export type NoteMode = "duzelt" | "reddet";

/** Kartın açıklaması: üç satır; taşarsa "devamı" ile yerinde açılır. */
function Description({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => setOverflow(el.scrollHeight > el.clientHeight + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, text]);
  return (
    <div className="km-onay-aciklama">
      <p ref={ref} data-acik={open || undefined}>
        {text}
      </p>
      {(overflow || open) && (
        <button
          type="button"
          className="km-devami"
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((a) => !a);
          }}
        >
          {open ? t.onay.dahaAz : t.onay.devami}
        </button>
      )}
    </div>
  );
}

function Thumbs({ kart: card, onOpen }: { kart: ApprovalCardView; onOpen: () => void }) {
  const items = card.gorseller.slice(0, THUMB_MAX);
  const more = card.gorseller.length - items.length;
  if (!items.length && card.adres) {
    return (
      <button
        type="button"
        className="km-onay-adres"
        onClick={(e) => {
          e.stopPropagation();
          onOpen();
        }}
      >
        <Globe aria-hidden />
        <span>{t.onay.canliOnizleme}</span>
        <ArrowUpRight aria-hidden />
      </button>
    );
  }
  if (!items.length) return null;
  return (
    <div className="km-onay-gorseller" aria-label={t.onay.gorselSayisi(card.gorseller.length)}>
      {items.map((g, i) => (
        <button
          key={g.src}
          type="button"
          className="km-onay-kucuk"
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
        >
          {g.tur === "video" ? (
            <video src={`${g.src}#t=0.1`} preload="metadata" muted playsInline />
          ) : (
            // Önizleme yerel API'den gelir; Next görsel iyileştirmesi gerekmez.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={g.src} alt="" loading="lazy" decoding="async" />
          )}
          {i === items.length - 1 && more > 0 && <span className="km-onay-fazla">+{more}</span>}
        </button>
      ))}
    </div>
  );
}

function NoteForm({
  mode,
  busy,
  onCancel,
  onSend,
}: {
  mode: NoteMode;
  busy: boolean;
  onCancel: () => void;
  onSend: (note: string) => void;
}) {
  const [note, setNote] = useState("");
  const o = texts.onaylar;
  return (
    <div className="km-onay-not" onClick={(e) => e.stopPropagation()}>
      <textarea
        autoFocus
        rows={2}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && note.trim()) onSend(note.trim());
          if (e.key === "Escape") {
            e.stopPropagation();
            onCancel();
          }
        }}
        placeholder={mode === "duzelt" ? o.fixNote : o.rejectNote}
      />
      <div className="km-onay-not-alt">
        <button type="button" className="km-e sade" onClick={onCancel} disabled={busy}>
          {t.onay.vazgec}
        </button>
        <button
          type="button"
          className={mode === "reddet" ? "km-e tehlike-dolu" : "km-e ana"}
          disabled={busy || !note.trim()}
          onClick={() => onSend(note.trim())}
        >
          {mode === "duzelt" ? t.eylem.duzelt : t.onay.reddet} · {t.onay.gonder}
        </button>
      </div>
    </div>
  );
}

export function ApprovalItem({
  o,
  kart: card,
  selected,
  unread,
  now,
  busy,
  note,
  avatar,
  onSelect,
  onOpen,
  onApprove,
  onNote,
  onSendNote,
}: {
  o: IncomingItem;
  kart: ApprovalCardView;
  selected: boolean;
  unread: boolean;
  now: number;
  busy: boolean;
  note: NoteMode | null;
  avatar: ReactNode;
  onSelect: () => void;
  onOpen: () => void;
  onApprove: () => void;
  onNote: (mode: NoteMode | null) => void;
  onSendNote: (mode: NoteMode, note: string) => void;
}) {
  const roleName = useRoleName();
  const who = card.role ? (roleName(card.role) ?? o.kim?.ad ?? null) : (o.kim?.ad ?? null);
  const approveLabel = texts.onaylar.onayla[card.action] ?? t.eylem.onayla;
  return (
    <div
      className="km-satir km-onay"
      data-anahtar={o.anahtar}
      data-secili={selected || undefined}
      tabIndex={selected ? 0 : -1}
      aria-current={selected || undefined}
      onClick={() => {
        onSelect();
        onOpen();
      }}
      onFocus={(e) => {
        if (e.target === e.currentTarget && !selected) onSelect();
      }}
    >
      {avatar}
      <div className="km-metin">
        <div className="km-onay-bas">
          <div className="km-t">
            {unread && <i className="km-okunmadi" aria-hidden />}
            <span>{o.baslik}</span>
          </div>
          <time dateTime={o.zaman} title={new Date(o.zaman).toLocaleString(local())}>
            {shortDuration(o.zaman, now)}
          </time>
        </div>
        {card.summary && <Description text={card.summary} />}
        <Thumbs kart={card} onOpen={onOpen} />
        <div className="km-onay-meta">
          {o.proje && <span>{o.proje.ad}</span>}
          {who && <span>{t.onay.teslim(who)}</span>}
          <span className="tabular-nums">#{card.no}</span>
        </div>
        <ChangeSummary kart={card} className="km-onay-dal" />
        {note ? (
          <NoteForm
            mode={note}
            busy={busy}
            onCancel={() => onNote(null)}
            onSend={(n) => onSendNote(note, n)}
          />
        ) : (
          <div className="km-onay-eylem">
            <button
              type="button"
              className={selected ? "km-e ana" : "km-e"}
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                onApprove();
              }}
            >
              <Check aria-hidden />
              {approveLabel}
              {selected && (
                <kbd>
                  <CornerDownLeft aria-hidden />
                </kbd>
              )}
            </button>
            <button
              type="button"
              className="km-e"
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                onNote("duzelt");
              }}
            >
              <PencilLine aria-hidden />
              {t.eylem.duzelt}
              {selected && <kbd>D</kbd>}
            </button>
            <button
              type="button"
              className="km-e tehlike"
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                onNote("reddet");
              }}
            >
              <X aria-hidden />
              {t.onay.reddet}
            </button>
            <button
              type="button"
              className="km-e sade km-onay-ac"
              onClick={(e) => {
                e.stopPropagation();
                onSelect();
                onOpen();
              }}
            >
              {t.onay.ayrinti}
              <ArrowUpRight aria-hidden />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
