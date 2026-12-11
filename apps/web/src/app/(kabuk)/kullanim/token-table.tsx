// Çalışan başına token tablosu: seçili pencerede rol başına önbellek hariç token, payı, önbellek
// okuma ve yardımcı ajan kısmı. Çubuk en çok harcayana göre ölçeklenir; yüzde pencere toplamından.
import Link from "next/link";
import { ChartCard } from "@/components/panel/chart-card";
import { InfoTip } from "@/components/panel/info-tip";
import type { Window, TableGroup, TableRow } from "@/lib/usage-stats/windows";
import { WINDOWS } from "@/lib/usage-stats/windows";
import { texts } from "@/lib/strings";
import { shortTokens } from "@/lib/usage";
import { cn } from "@/lib/utils";
import { number, lazy, percent } from "@/lib/language";

const t = lazy(() => texts.kullanim.tokenTable);

/** Sütunlar: ad · token + çubuk · pay · önbellek okuma · yardımcı (dar ekranda son ikisi gizli). */
const COLUMNS =
  "grid grid-cols-[minmax(0,1.3fr)_minmax(0,1.6fr)_3.5rem] items-center gap-x-4 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_3.5rem_6rem_6rem]";

function NumberCell({ n, className }: { n: number; className?: string }) {
  return (
    <span className={cn("tabular-nums", className)} title={`${number(n)} token`}>
      {n > 0 ? shortTokens(n) : "—"}
    </span>
  );
}

function Line({ r, most }: { r: TableRow; most: number }) {
  const empty = r.toplam === 0;
  return (
    <div className={cn(COLUMNS, "min-h-11 px-5 py-2")}>
      <span className="flex min-w-0 items-baseline gap-2">
        <span className={cn("truncate text-sm", empty && "text-muted-foreground")}>{r.ad}</span>
        {r.model && (
          <span className="text-subtle-foreground shrink-0 truncate text-xs">{r.model}</span>
        )}
      </span>
      <span className="flex min-w-0 items-center gap-3">
        <span className="bg-panel-raised h-1.5 min-w-0 flex-1 overflow-hidden rounded-full">
          {!empty && (
            <span
              className="bg-pastel-lavender block h-full rounded-full"
              style={{ width: `${Math.max((r.toplam / most) * 100, 1.5)}%` }}
            />
          )}
        </span>
        <NumberCell
          n={r.toplam}
          className={cn("w-16 shrink-0 text-right text-[13px]", empty && "text-subtle-foreground")}
        />
      </span>
      <span className="text-muted-foreground text-right text-[13px] tabular-nums">
        {empty ? "—" : percent(r.pay < 1 ? "<1" : Math.round(r.pay))}
      </span>
      <NumberCell
        n={r.okuma}
        className="text-subtle-foreground hidden text-right text-[13px] sm:block"
      />
      <NumberCell
        n={r.yardimci}
        className="text-subtle-foreground hidden text-right text-[13px] sm:block"
      />
    </div>
  );
}

export function WindowSelector({ value }: { value: Window }) {
  return (
    <nav
      aria-label={t.pencere}
      className="border-panel-line bg-panel-card inline-flex items-center gap-1 rounded-lg border p-1"
    >
      {WINDOWS.map((p) => {
        const active = p === value;
        return (
          <Link
            key={p}
            href={p === "5s" ? "/kullanim" : `/kullanim?pencere=${p}`}
            scroll={false}
            aria-current={active ? "true" : undefined}
            className={cn(
              "focus-visible:ring-ring rounded-md px-3 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2",
              active
                ? "bg-panel-raised text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.windows[p]}
          </Link>
        );
      })}
    </nav>
  );
}

export function TokenTable({
  pencere: win,
  aciklama: description,
  gruplar: groups,
  toplam: total,
  okuma: reading,
  durum: status,
}: {
  pencere: Window;
  aciklama: string;
  gruplar: TableGroup[] | null;
  toplam: number;
  okuma: number;
  /** "Kayıtlar 20 sn önce tarandı" ya da "taranıyor". */
  durum: string;
}) {
  const most = Math.max(1, ...(groups ?? []).flatMap((g) => g.satirlar.map((r) => r.toplam)));
  return (
    <ChartCard
      className="col-span-12"
      title={
        <span className="flex items-center gap-2">
          {t.baslik}
          <InfoTip label={texts.kullanim.bilgi}>{t.not}</InfoTip>
        </span>
      }
      description={description}
      action={<WindowSelector value={win} />}
      bodyClassName="px-0 pb-0"
    >
      <div
        className={cn(
          COLUMNS,
          "border-panel-line text-subtle-foreground border-b px-5 pb-2 text-xs",
        )}
      >
        <span>{t.sutun.rol}</span>
        <span className="text-right">{t.sutun.token}</span>
        <span className="text-right">{t.sutun.pay}</span>
        <span className="hidden text-right sm:block">{t.sutun.okuma}</span>
        <span className="hidden text-right sm:block">{t.sutun.yardimci}</span>
      </div>
      {groups === null ? (
        <p className="text-muted-foreground px-5 py-8 text-center text-[13px]">{t.taraniyor}</p>
      ) : (
        groups.map((g) => (
          <section key={g.grup} className="border-panel-line border-b py-1">
            <h3 className="text-subtle-foreground px-5 pt-2 pb-1 text-[12px] leading-5 font-semibold">
              {t.groups[g.grup]}
            </h3>
            {g.satirlar.map((r) => (
              <Line key={r.id} r={r} most={most} />
            ))}
          </section>
        ))
      )}
      <div
        className={cn(COLUMNS, "border-panel-line bg-panel-raised/40 min-h-11 border-b px-5 py-2")}
      >
        <span className="text-sm font-medium">{t.toplam}</span>
        <NumberCell n={total} className="text-right text-[13px] font-medium" />
        <span />
        <NumberCell
          n={reading}
          className="text-muted-foreground hidden text-right text-[13px] sm:block"
        />
        <span className="hidden sm:block" />
      </div>
      <p className="text-subtle-foreground px-5 py-3 text-xs">{status}</p>
    </ChartCard>
  );
}
