"use client";

// Abonelikler: satıra tıklayınca aynı yerde düzenleme formu açılır; "Ekle" yeni satır formu.
// Sade: ad, ücret, para birimi, dönem, yenileme günü. Silme yok, "Pasif yap" var.
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/utils";
import { local } from "@/lib/language";
import { subscriptionText } from "@/lib/strings-extra";
import { Button } from "./ui/button";
import { Group } from "./ui/card";
import { DateField } from "./ui/date-field";

export interface SubscriptionRow {
  id: string;
  name: string;
  fee: number;
  currency: string;
  period: "aylik" | "yillik";
  renewalDate: string | null;
  notes: string;
  active: boolean;
}

const money = (v: number, c: string) =>
  subscriptionText.fee(v.toLocaleString(local(), { maximumFractionDigits: 2 }), c);

const day = (d: string | null) =>
  d
    ? new Date(`${d}T12:00:00Z`).toLocaleDateString(local(), { day: "numeric", month: "short" })
    : null;

const input =
  // Telefonda 44 px ve 16 px yazı (iOS odakta yakınlaştırmasın).
  "border-panel-line bg-panel-raised focus:border-foreground/40 h-9 rounded-xl border px-3 text-sm outline-none max-sm:h-11 max-sm:text-base";

function Form({ initial, onDone }: { initial: Partial<SubscriptionRow>; onDone: () => void }) {
  const router = useRouter();
  const [v, setV] = useState({
    name: initial.name ?? "",
    fee: initial.fee !== undefined ? String(initial.fee) : "",
    currency: initial.currency ?? "USD",
    period: initial.period ?? "aylik",
    renewalDate: initial.renewalDate ?? "",
    notes: initial.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (active: boolean) => {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/subscriptions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...(initial.id ? { id: initial.id } : {}),
        name: v.name,
        fee: Number(v.fee.replace(",", ".")),
        currency: v.currency,
        period: v.period,
        renewalDate: v.renewalDate || null,
        notes: v.notes,
        active,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(data.error ?? subscriptionText.saveFailed);
      return;
    }
    onDone();
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-3 px-4 py-3.5">
      {/* İki satır: ad tam genişlikte, altında ücret · para birimi · dönem · yenileme günü. Kart
          ~610 px; tek satırdaki beş sütun dönem kutusunu dışarı taşırıyordu. */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_5rem_minmax(0,7rem)_minmax(0,9.5rem)]">
        <input
          className={cn(input, "col-span-full")}
          placeholder={subscriptionText.namePlaceholder}
          value={v.name}
          onChange={(e) => setV({ ...v, name: e.target.value })}
        />
        <input
          className={input}
          placeholder={subscriptionText.feePlaceholder}
          inputMode="decimal"
          value={v.fee}
          onChange={(e) => setV({ ...v, fee: e.target.value })}
        />
        <input
          className={cn(input, "uppercase")}
          placeholder="USD"
          maxLength={3}
          value={v.currency}
          onChange={(e) => setV({ ...v, currency: e.target.value.toUpperCase() })}
        />
        <select
          className={input}
          value={v.period}
          onChange={(e) => setV({ ...v, period: e.target.value as "aylik" | "yillik" })}
        >
          <option value="aylik">{subscriptionText.monthly}</option>
          <option value="yillik">{subscriptionText.yearly}</option>
        </select>
        <DateField
          className={input}
          value={v.renewalDate}
          onChange={(iso) => setV({ ...v, renewalDate: iso })}
          placeholder={subscriptionText.refreshDay}
          aria-label={subscriptionText.refreshDay}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          disabled={busy || !v.name.trim() || !v.fee}
          onClick={() => void save(true)}
          className="max-sm:h-11 max-sm:px-4"
        >
          {subscriptionText.save}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={onDone}
          className="max-sm:h-11 max-sm:px-4"
        >
          {subscriptionText.giveUp}
        </Button>
        {initial.id && initial.active && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void save(false)}
            className="hover:text-status-error ml-auto max-sm:h-11 max-sm:px-4"
          >
            {subscriptionText.makePassive}
          </Button>
        )}
      </div>
      {error && <p className="text-status-error text-xs">{error}</p>}
    </div>
  );
}

export function SubscriptionList({ rows }: { rows: SubscriptionRow[] }) {
  const [editing, setEditing] = useState<string | null>(null);
  const sorted = [...rows].sort((a, b) => Number(b.active) - Number(a.active));
  return (
    <Group className="border-panel-line bg-panel-card divide-panel-line rounded-xl">
      {sorted.map((r) =>
        editing === r.id ? (
          <Form key={r.id} initial={r} onDone={() => setEditing(null)} />
        ) : (
          <button
            key={r.id}
            type="button"
            onClick={() => setEditing(r.id)}
            className={cn(
              "hover:bg-panel-raised/60 transition-soft flex min-h-11 w-full items-center gap-4 px-4 py-3 text-left transition-colors",
              !r.active && "opacity-50",
            )}
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-sm">{r.name}</span>
              <span className="text-subtle-foreground text-xs">
                {r.active
                  ? r.renewalDate
                    ? subscriptionText.refresh(day(r.renewalDate))
                    : subscriptionText.noRefresh
                  : subscriptionText.passive}
              </span>
            </span>
            <span className="text-muted-foreground shrink-0 text-[13px] tabular-nums">
              {money(r.fee, r.currency)}
              <span className="text-subtle-foreground">
                {r.period === "yillik" ? subscriptionText.year : subscriptionText.ay}
              </span>
            </span>
          </button>
        ),
      )}
      {editing === "yeni" ? (
        <Form initial={{}} onDone={() => setEditing(null)} />
      ) : (
        <button
          type="button"
          onClick={() => setEditing("yeni")}
          className="text-muted-foreground hover:text-foreground hover:bg-panel-raised/60 transition-soft flex min-h-11 w-full items-center gap-2 px-4 py-3 text-sm transition-colors"
        >
          <Plus className="size-4" aria-hidden />
          {subscriptionText.add}
        </button>
      )}
    </Group>
  );
}
