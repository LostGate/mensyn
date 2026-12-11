"use client";
// Kartın bağlam katmanı (#128; 2026-12-04 "Context" paneli düzenine geçti). Üstte kullanılan
// yüzde ve toplam/pencere, kategori dilimlerinden ince çubuk; otomatik özetleme satırı; her kategori
// için renk karesi, ad, token ve yüzde (büyükten küçüğe); boşlukla ayrı özetleme payı ve boş alan;
// ertelenmiş satırlar; en altta açılır kapanır sayımlar (MCP tools, Memory files, Skills …). Toplam
// canlı (statusline); kategoriler son /context ölçümünden, mesajlar canlı toplamdan tahmin edilir
// (context-estimate.ts, "tahmini" işareti). Değeri olmayan alan gizlenir.
import type { TeamContextDump } from "@workspace/db";
import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { number, local, percent } from "@/lib/language";
import { teamExtraText } from "@/lib/strings-extra";
import { cn } from "@/lib/utils";
import { estimateLive } from "@/lib/context-estimate";

type Glyph = "dolu" | "kismi" | "bos" | "pay";

export interface ContextCategoryFull {
  ad: string;
  deger: string;
  oran: string;
  renk: string;
  g: Glyph;
  token: number;
  ertelenmis?: true;
}

/** context-<rol>.json (koordinatörün context-output.ts çıktısı). */
export interface ContextDumpFull {
  zaman: string;
  model?: string;
  modelId?: string;
  ozet?: string;
  toplam: number;
  pencere: number;
  yuzde: number;
  izgara?: { g: Glyph; r: string }[][];
  kategoriBasligi?: string;
  kategoriler: ContextCategoryFull[];
  notlar: { ad: string; deger: string }[];
  bolumler: {
    baslik: string;
    ek?: string;
    sayi?: number;
    gruplar: { ad?: string; ogeler: { ad: string; deger?: string }[] }[];
  }[];
}

/** "54.9k", "400k", "1m": Claude Code'un kısa token yazımı (hafif özetten değer üretirken). */
export function formatShort(n: number): string {
  if (n >= 1e6) return `${+(n / 1e6).toFixed(1)}m`;
  if (n >= 1e3) return `${+(n / 1e3).toFixed(1)}k`;
  return String(n);
}

/** Paneldeki token yazımı: "123.1K", "1M", "33" (ondalık ayırıcı dile göre). */
export function panelToken(n: number): string {
  const d = (x: number) => number(x, { maximumFractionDigits: 1 });
  if (n >= 999_950) return `${d(n / 1e6)}M`;
  if (n >= 1e3) return `${d(n / 1e3)}K`;
  return number(Math.round(n));
}

/** Claude Code'un yüzde metni ("12.3%", "<0.1%") → dile göre ("%12,3"); yoksa boş. */
export function panelPercent(oran: string): string {
  const m = /^(<)?\s*([\d.]+)%$/.exec(oran.trim());
  if (!m) return "";
  // Ondalık hane sayısı yazıldığı gibi ("1.0%" → "%1,0").
  const digits = m[2]!.split(".")[1]?.length ?? 0;
  const value = number(Number(m[2]), {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${m[1] ?? ""}${percent(value)}`;
}

const hour = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleTimeString(local(), { hour: "2-digit", minute: "2-digit" });
};

/** Son /context ölçümünün katman başlığındaki metni. */
export const lastMeasurementText = (c: TeamContextDump["context"] | undefined) =>
  c?.time ? teamExtraText.lastMeasurement(hour(c.time)) : undefined;

/** Kategori türü: kullanılan, boş alan, özetleme payı, ertelenmiş. */
type Kind = "used" | "free" | "buffer" | "deferred";
const kindOf = (k: ContextCategoryFull): Kind =>
  k.ertelenmis || /\(deferred\)/i.test(k.ad)
    ? "deferred"
    : k.g === "bos"
      ? "free"
      : k.g === "pay"
        ? "buffer"
        : "used";

/**
 * Kategori rengi: bilinen adlar uygulamanın terminal paletinden (referanstaki mavi / turuncu /
 * camgöbeği / amber dağılımıyla); bilinmeyen ad Claude Code'un yazdığı renkle.
 */
const NAME_COLOR: Record<string, string> = {
  Messages: "var(--terminal-arastiriyor)",
  "MCP tools": "var(--terminal-calisiyor)",
  "System tools": "var(--terminal-bekliyor)",
  Skills: "var(--terminal-onay)",
  "Custom agents": "var(--terminal-dusunuyor)",
  "System prompt": "var(--terminal-muted)",
  "Memory files": "var(--terminal-muted)",
  "MCP server instructions": "var(--terminal-muted)",
};
const KIND_COLOR: Record<Exclude<Kind, "used">, string> = {
  buffer: "rgb(255 255 255 / 0.26)",
  free: "rgb(255 255 255 / 0.09)",
  deferred: "rgb(255 255 255 / 0.18)",
};
function categoryColor(k: ContextCategoryFull): string {
  const kind = kindOf(k);
  if (kind !== "used") return KIND_COLOR[kind];
  return NAME_COLOR[k.ad] ?? (k.renk || "var(--terminal-muted)");
}

/** Hafif özet → tam görünüm (bölüm listeleri yalnız hafıza dosyalarından). */
function fromSummaryFull(c: NonNullable<TeamContextDump["context"]>): ContextDumpFull {
  const categories = c.categories.map((k): ContextCategoryFull => {
    const g: Glyph = k.kind === "free" ? "bos" : k.kind === "buffer" ? "pay" : "dolu";
    const deferred = k.kind === "deferred";
    return {
      ad: k.name,
      token: k.token,
      deger: k.value ?? formatShort(k.token),
      // Ertelenmiş satır pencerede yer tutmaz: Claude Code gibi yüzdesiz.
      oran:
        k.ratio ?? (deferred || !c.window ? "" : `${+((k.token / c.window) * 100).toFixed(1)}%`),
      renk: k.color ?? "",
      g,
      ...(deferred ? { ertelenmis: true as const } : {}),
    };
  });
  return {
    zaman: c.time,
    ...(c.model ? { model: c.model } : {}),
    ...(c.modelId ? { modelId: c.modelId } : {}),
    toplam: c.total,
    pencere: c.window,
    yuzde: c.window ? Math.round((c.total / c.window) * 100) : 0,
    kategoriler: categories,
    notlar: [],
    bolumler: c.memory.length
      ? [
          {
            baslik: "Memory files",
            ek: "/memory",
            sayi: c.memory.length,
            gruplar: [
              {
                ogeler: c.memory.map((h) => ({
                  ad: h.name,
                  deger: `${formatShort(h.token)} tokens`,
                })),
              },
            ],
          },
        ]
      : [],
  };
}

/**
 * Katman açıkken rolün tam dökümü: yeni /context gelince (zaman değişince) yeniden okunur. Dosya
 * ölçüm anını `time` alanında yazar (eski dosya `zaman`).
 */
function useFullDump(role: string, time: string | undefined, fake: boolean) {
  // Sahte modda (?sahte=1) deneme betiği tam dökümü dışarıdan verir (gerçek /context çıktısı);
  // katman her açılışta yeniden kurulur, ilk değer yeter.
  const [full, setFull] = useState<ContextDumpFull | null>(() =>
    fake && typeof window !== "undefined"
      ? ((window as { __fakeContextFull?: Record<string, ContextDumpFull> }).__fakeContextFull?.[
          role
        ] ?? null)
      : null,
  );
  useEffect(() => {
    if (fake || !time) return;
    let cancel = false;
    fetch(`/api/team/context?role=${encodeURIComponent(role)}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<ContextDumpFull & { time?: string }>) : null))
      .then((j) => {
        if (!cancel) setFull(j ? { ...j, zaman: j.time ?? j.zaman } : null);
      })
      .catch(() => {});
    return () => {
      cancel = true;
    };
  }, [role, time, fake]);
  return full;
}

type MeasureState = "olculuyor" | "bekliyor";

/** Ölçüm notu: "Ölçülüyor…" ya da "Çalışan boşalınca ölçülecek". */
function MeasureNote({ state }: { state: MeasureState }) {
  return (
    <div
      data-olcum={state}
      role="status"
      className="mb-3 flex items-center gap-2 text-[12px] leading-4 text-terminal-muted"
    >
      <span
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          state === "olculuyor"
            ? "animate-pulse bg-terminal-arastiriyor motion-reduce:animate-none"
            : "bg-terminal-onay",
        )}
      />
      {state === "olculuyor"
        ? teamExtraText.contextMeasuring
        : teamExtraText.contextMeasureWhenIdle}
    </div>
  );
}

/**
 * Kartın bağlam katmanının içeriği (2026-12-06 canlı): toplam ve pencere her model cevabından sonra
 * (statusline); kategoriler son /context ölçümünden, mesajlar canlı toplamdan tahmin edilir
 * ("tahmini" işareti). Ölçüm istenmez: düzeltme /context'i çalışan boşken sunucudan gider.
 */
export function ContextView({
  rol: role,
  token,
  dump,
  fake = false,
  hideTotal = false,
}: {
  rol: string;
  /** Canlı bağlam (son model isteği). */
  token: number | null | undefined;
  dump: TeamContextDump | undefined;
  fake?: boolean;
  /** Toplam satırı çizilmez (çalışan penceresinde üstteki gösterge söyler); çubuk ve döküm kalır. */
  hideTotal?: boolean;
}) {
  const ctx = dump?.context;
  const file = useFullDump(role, ctx?.time, fake);
  // Dosya eski ölçümdense (ya da yoksa) hafif özetten kur: çubuk ve liste aynı ölçümden gelsin.
  const measured =
    file && (fake || file.zaman === ctx?.time) ? file : ctx ? fromSummaryFull(ctx) : null;
  const total = dump?.live?.total ?? token ?? null;
  // Ölçüm canlı veriden yeniyse ölçüm geçerli (tahmin yalnız ölçümden sonraki cevaplar için).
  const newer =
    !dump?.live?.time || !ctx?.time || Date.parse(dump.live.time) > Date.parse(ctx.time);
  const live = total !== null && newer ? { total, window: dump?.live?.window ?? 0 } : null;
  const estimate = measured && live ? estimateLive(measured, live) : null;
  const full = estimate ?? measured;
  const estimated = estimate?.estimated ?? false;
  const measure = dump?.measurement?.status;
  return (
    <div data-context-gorunumu className="flex flex-col text-[13px] leading-5">
      {measure && <MeasureNote state={measure} />}
      {full ? (
        <ContextOutput c={full} estimated={estimated} hideTotal={hideTotal} />
      ) : hideTotal ? (
        !measure && (
          <p className="text-[12px] leading-[18px] text-terminal-muted">
            {teamExtraText.contextMeasureWhenIdle}
          </p>
        )
      ) : (
        <>
          {/* Kategori dökümü yok (oturumda henüz ölçüm yok): canlı toplam ve varsa yüzde. */}
          <div data-canli-toplam className="flex items-center gap-2 tabular-nums">
            <span className="size-1.5 shrink-0 rounded-full bg-terminal-bitti" />
            <span className="font-medium text-terminal-fg">
              {live?.window
                ? teamExtraText.contextUsed(percent(Math.round((live.total / live.window) * 100)))
                : teamExtraText.currentActivity}
            </span>
            <span className="text-terminal-muted">{teamExtraText.liveShort}</span>
            <span className="ml-auto text-terminal-soft">
              {live ? panelToken(live.total) : "—"}
              {live?.window ? ` / ${panelToken(live.window)}` : ""}
            </span>
          </div>
          {!measure && (
            <p className="mt-2.5 text-[12px] leading-[18px] text-terminal-muted">
              {teamExtraText.contextMeasureWhenIdle}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** Kategori satırı: kare, ad, token, yüzde (yüzde yoksa "—"). */
function Row({ k }: { k: ContextCategoryFull }) {
  const kind = kindOf(k);
  const p = panelPercent(k.oran);
  return (
    <div
      data-kategori={k.ad}
      data-tur={kind}
      className="grid h-6 grid-cols-[10px_minmax(0,1fr)_auto_3.25rem] items-center gap-x-2.5 tabular-nums"
    >
      <span className="size-2.5 rounded-[3px]" style={{ background: categoryColor(k) }} />
      <span className="truncate text-terminal-soft">{teamExtraText.contextCategory(k.ad)}</span>
      <span className="text-right text-terminal-soft">{panelToken(k.token)}</span>
      <span
        className={cn(
          "text-right",
          p && kind !== "deferred" ? "font-semibold text-terminal-fg" : "text-terminal-muted",
        )}
      >
        {kind === "deferred" || !p ? "—" : p}
      </span>
    </div>
  );
}

/** Altta açılır kapanır sayım satırı (öğe listesi varsa açılır). */
function Section({ b }: { b: ContextDumpFull["bolumler"][number] }) {
  const [open, setOpen] = useState(false);
  const items = b.gruplar.some((g) => g.ogeler.length);
  const count = b.sayi ?? b.gruplar.reduce((n, g) => n + g.ogeler.length, 0);
  const head = (
    <>
      <ChevronRight
        aria-hidden
        strokeWidth={2}
        className={cn(
          "size-3.5 shrink-0 text-terminal-muted transition-transform duration-(--sure-hizli) ease-out",
          open && "rotate-90",
          !items && "opacity-40",
        )}
      />
      <span className="min-w-0 flex-1 truncate text-left text-terminal-soft">
        {teamExtraText.contextCategory(b.baslik)}
      </span>
      <span className="text-terminal-muted tabular-nums">{number(count)}</span>
    </>
  );
  return (
    <div data-context-bolum={b.baslik} className="flex flex-col">
      {items ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((x) => !x)}
          className="-mx-1.5 flex h-6 items-center gap-2 rounded-md px-1.5 outline-none transition-colors duration-(--sure-hizli) ease-out hover:bg-white/[0.05] focus-visible:ring-1 focus-visible:ring-white/25"
        >
          {head}
        </button>
      ) : (
        <div className="flex h-6 items-center gap-2">{head}</div>
      )}
      {open && (
        <div
          data-bolum-ogeler
          className="mb-1 ml-[7px] flex flex-col border-l border-white/[0.08] pl-3.5"
        >
          {b.gruplar.map((g, gi) => (
            <div key={gi} className={cn("flex flex-col", gi > 0 && "mt-1.5")}>
              {g.ad && (
                <div className="text-[11px] leading-5 font-medium text-terminal-muted">{g.ad}</div>
              )}
              {g.ogeler.map((o, oi) => (
                <div key={oi} className="flex h-5 items-center gap-3 text-[12px]">
                  <span className="min-w-0 flex-1 truncate text-terminal-soft">{o.ad}</span>
                  {o.deger && (
                    <span className="shrink-0 text-terminal-muted tabular-nums">
                      {panelToken(tokenOf(o.deger))}
                    </span>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** "~330 tokens", "< 20 tokens", "1.4k tokens" → sayı. */
function tokenOf(s: string): number {
  const m = /([\d.,]+)\s*([km])?/i.exec(s);
  if (!m) return 0;
  const n = Number(m[1]!.replace(/,/g, ""));
  const k = m[2]?.toLowerCase();
  return Math.round(n * (k === "m" ? 1e6 : k === "k" ? 1e3 : 1));
}

/** "Context" paneli düzeninde döküm. */
export function ContextOutput({
  c,
  estimated = false,
  hideTotal = false,
}: {
  c: ContextDumpFull;
  estimated?: boolean;
  hideTotal?: boolean;
}) {
  const used = c.kategoriler
    .filter((k) => kindOf(k) === "used" && k.token > 0)
    .sort((a, b) => b.token - a.token);
  const buffer = c.kategoriler.find((k) => kindOf(k) === "buffer" && k.token > 0);
  const free = c.kategoriler.find((k) => kindOf(k) === "free" && k.token > 0);
  const deferred = c.kategoriler.filter((k) => kindOf(k) === "deferred" && k.token > 0);
  const auto = c.notlar.find((n) => /auto-?compact/i.test(n.ad));
  const autoValue = auto
    ? /^auto\b/i.test(auto.deger)
      ? teamExtraText.autoCompactAuto
      : auto.deger.replace(/\s*tokens?\b/i, "")
    : null;
  const win = c.pencere;
  return (
    <div data-context-cikti className="flex flex-col">
      <div
        className={cn(
          "flex items-baseline justify-between gap-3 tabular-nums",
          hideTotal && "hidden",
        )}
      >
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="font-medium text-terminal-fg">
            {win ? teamExtraText.contextUsed(percent(c.yuzde)) : teamExtraText.contextUsedUnknown}
          </span>
          {/* Mesajlar canlı toplamdan, diğer kategoriler son /context ölçümünden. */}
          {estimated && (
            <span
              data-tahmini
              title={teamExtraText.contextEstimatedHint}
              className="text-[11px] leading-4 text-terminal-muted"
            >
              {teamExtraText.contextEstimated}
            </span>
          )}
        </span>
        <span className="text-terminal-muted" data-toplam>
          {panelToken(c.toplam)}
          {win ? ` / ${panelToken(win)}` : ""}
        </span>
      </div>
      {win > 0 && (
        <div
          data-context-cubuk
          aria-hidden
          className={cn(
            "flex h-1 gap-px overflow-hidden rounded-full bg-white/[0.08]",
            !hideTotal && "mt-2",
          )}
        >
          {used.map((k) => (
            <span
              key={k.ad}
              data-dilim={k.ad}
              className="h-full shrink-0 first:rounded-l-full"
              style={{
                width: `${Math.min(100, (k.token / win) * 100)}%`,
                minWidth: 2,
                background: categoryColor(k),
              }}
            />
          ))}
        </div>
      )}
      {autoValue && (
        <div data-otomatik-ozet className="mt-4">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-terminal-fg">{teamExtraText.autoCompactAt}</span>
            <span className="text-terminal-soft">{autoValue}</span>
          </div>
          <p className="mt-0.5 text-[12px] leading-[18px] text-terminal-muted">
            {teamExtraText.autoCompactHint}
          </p>
        </div>
      )}
      {used.length > 0 && (
        <div className="mt-3 flex flex-col">
          {used.map((k) => (
            <Row key={k.ad} k={k} />
          ))}
        </div>
      )}
      {(buffer || free) && (
        <div className="mt-4 flex flex-col">
          {buffer && <Row k={buffer} />}
          {free && <Row k={free} />}
        </div>
      )}
      {deferred.length > 0 && (
        <div className="mt-2 flex flex-col">
          {deferred.map((k) => (
            <Row key={k.ad} k={k} />
          ))}
        </div>
      )}
      {c.bolumler.length > 0 && (
        <div className="mt-3 flex flex-col border-t border-white/[0.06] pt-2">
          {c.bolumler.map((b) => (
            <Section key={b.baslik} b={b} />
          ))}
        </div>
      )}
    </div>
  );
}
