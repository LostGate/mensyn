"use client";

// Gündem'de onay kartının ayrıntı paneli (2026-12-06): gelen kutusundaki onay öğesine tıklanınca sağdan
// açılır, sayfadan çıkılmaz. İçerik ?kart=N sayfasıyla aynı bileşen (büyük görseller, önce/sonra,
// açıklama, gerekçe, teknik ayrıntı, karar çubuğu). Esc / arka plan / X kapatır; üstteki oklar
// önceki/sonraki onay kartına geçer. Telefonda tam ekran.
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { CardDetailView } from "@/components/approvals/card-detail-view";
import type { ApprovalCardView } from "@/lib/command-center-types";
import { commandCenterTexts } from "@/lib/strings";
import { shellExtraText } from "@/lib/strings-extra";

const t = commandCenterTexts;
const noop = () => () => {};

export function CardDrawer({
  kart: card,
  renk: color,
  sira,
  onClose,
  onMove,
  onDecided,
}: {
  kart: ApprovalCardView;
  renk: string | undefined;
  /** Panelde gezinme: bu kartın onay kartları arasındaki yeri. */
  sira: { i: number; n: number };
  onClose: () => void;
  onMove: (d: 1 | -1) => void;
  onDecided: (decision: "onayla" | "duzelt" | "reddet") => void;
}) {
  // Portal yalnız tarayıcıda (adresle açılan panel sunucu çiziminde boş kalır, ilk karede gelir).
  const mounted = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  const panel = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);

  // Açılınca odak panele; kapanınca odak açan öğeye döner.
  useEffect(() => {
    if (!mounted) return;
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    return () => opener?.focus?.({ preventScroll: true });
  }, [mounted]);

  // Kart değişince baştan okunur.
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [card.id]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Galerinin tam ekranı açıkken Esc ve oklar onundur.
      if (document.querySelector("[data-tam-ekran]")) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const nav = "km-cekmece-dugme";
  if (!mounted) return null;
  return createPortal(
    <div className="km-cekmece-kap" onClick={onClose} data-testid="onay-paneli">
      <aside
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={`${t.onay.panel} #${card.no}`}
        tabIndex={-1}
        className="km-cekmece"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="km-cekmece-ust">
          <span className="km-cekmece-baslik">
            {t.onay.panel}
            {sira.n > 1 && (
              <span className="km-cekmece-sira">
                {sira.i + 1} / {sira.n}
              </span>
            )}
          </span>
          <span className="km-cekmece-eylem">
            {sira.n > 1 && (
              <>
                <button
                  type="button"
                  className={nav}
                  disabled={sira.i === 0}
                  onClick={() => onMove(-1)}
                  aria-label={shellExtraText.onceki}
                  title={shellExtraText.onceki}
                >
                  <ChevronUp aria-hidden />
                </button>
                <button
                  type="button"
                  className={nav}
                  disabled={sira.i >= sira.n - 1}
                  onClick={() => onMove(1)}
                  aria-label={shellExtraText.sonraki}
                  title={shellExtraText.sonraki}
                >
                  <ChevronDown aria-hidden />
                </button>
              </>
            )}
            <button
              type="button"
              className="km-cekmece-dugme"
              onClick={onClose}
              aria-label={t.onay.kapat}
              title={`${t.onay.kapat} (Esc)`}
            >
              <X aria-hidden />
            </button>
          </span>
        </div>
        <div ref={body} className="km-cekmece-govde">
          <CardDetailView
            key={card.id}
            kart={card}
            renk={color}
            cerceve={false}
            onDecided={onDecided}
          />
        </div>
      </aside>
    </div>,
    document.body,
  );
}
