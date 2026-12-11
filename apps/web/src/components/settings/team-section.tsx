"use client";

// Ayarlar › Ekip: ajan sayısı (2–12, bilgisayara göre öneriyle), her ajanın adı ve modeli. Değişiklik
// /api/setup'a yazılır; terminal sunucusu kurulumu izler: yeni ajanın terminali hemen açılır, çıkan
// ajan elindeki işi bitirince kapanır, modeli değişen ajan boştayken aynı konuşmayla yeniden açılır.
import { ChevronDown, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  AGENT_CPU_CORES,
  AGENT_RAM_GB,
  WORKER_COUNT_MAX,
  WORKER_COUNT_MIN,
  WORKER_MODEL_IDS,
  WORKER_MODEL_KEYS,
  modelLabel,
  type SetupView,
  type TeamRecommendation,
  type WorkerModelKey,
} from "@workspace/shared";
import { DropdownMenu } from "@/components/chat/dropdown-menu";
import { useRoleName } from "@/components/first-setup";
import { Button } from "@/components/ui/button";
import { activeLanguage } from "@/lib/language";
import { settingsText } from "@/lib/strings-settings";
import { useLeavingPoll, useLeavingRoles } from "@/lib/team-roster";
import { cn } from "@/lib/utils";
import { Group, Row, SaveIndicator, SectionHeader, TextField, useSaveState } from "./controls";
import { ChecklistRow } from "./checklist-row";
import { Avatar } from "./sections";
import { patchSetup } from "./use-setup";

interface Recommendation extends TeamRecommendation {
  machine: { totalRamGb: number; logicalCores: number; cpuLoad: number | null };
}

/** Öneri bir kez sorulur (bölüm açılınca) ve sayı değişince yenilenir. */
function useRecommendation(count: number): Recommendation | null {
  const [value, setValue] = useState<Recommendation | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/team/recommendation", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Recommendation>) : null))
      .then((v) => alive && v && setValue(v))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [count]);
  return value;
}

const decimal = (v: number) =>
  v.toLocaleString(activeLanguage() === "en" ? "en-US" : "tr-TR", { maximumFractionDigits: 1 });

/** Önerinin kısa gerekçesi: makine, ölçülen ajan payı, sınırı ne belirliyor, şu anki yük. */
export function recommendationReason(r: Recommendation): string {
  const t = settingsText.team;
  const limit = r.limitedBy === "ram" ? t.limit.ram(decimal(r.otherRamGb)) : t.limit[r.limitedBy];
  const busy =
    r.machine.cpuLoad !== null && r.machine.cpuLoad >= 70 ? ` ${t.busyCpu(r.machine.cpuLoad)}` : "";
  return `${t.machine(Math.round(r.machine.totalRamGb), r.machine.logicalCores)}. ${t.perAgent(decimal(AGENT_RAM_GB), decimal(AGENT_CPU_CORES))} ${limit}${busy}`;
}

const stepClass =
  "text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:ring-ring flex size-8 items-center justify-center rounded-lg outline-none transition-colors focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-40";

function CountStepper({
  value,
  disabled,
  onChange,
}: {
  value: number;
  disabled: boolean;
  onChange: (n: number) => void;
}) {
  const t = settingsText.team;
  return (
    <div
      role="group"
      aria-label={t.count}
      className="border-border-strong bg-background flex items-center rounded-lg border"
      data-agent-count={value}
    >
      <button
        type="button"
        aria-label={t.decrease}
        className={stepClass}
        disabled={disabled || value <= WORKER_COUNT_MIN}
        onClick={() => onChange(value - 1)}
      >
        <Minus aria-hidden className="size-4" />
      </button>
      <span
        aria-live="polite"
        className="w-8 text-center text-[14px] leading-5 font-medium tabular-nums"
      >
        {value}
      </span>
      <button
        type="button"
        aria-label={t.increase}
        className={stepClass}
        disabled={disabled || value >= WORKER_COUNT_MAX}
        onClick={() => onChange(value + 1)}
      >
        <Plus aria-hidden className="size-4" />
      </button>
    </div>
  );
}

function ModelSelect({
  role,
  label,
  value,
  onSelect,
}: {
  role: string;
  label: string;
  value: WorkerModelKey;
  onSelect: (key: WorkerModelKey) => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const name = (key: WorkerModelKey) => modelLabel(WORKER_MODEL_IDS[key]);
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}: ${name(value)}`}
        data-agent-model={role}
        onClick={() => setOpen((a) => !a)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={cn(
          "bg-background border-border-strong hover:border-(--subtle-foreground) focus-visible:border-ring focus-visible:ring-ring/25 flex h-8 w-32 items-center justify-between gap-2 rounded-lg border pr-2 pl-3 text-[14px] leading-5 outline-none transition-[border-color,box-shadow] focus-visible:ring-2",
          open && "border-ring",
        )}
      >
        <span className="truncate">{name(value)}</span>
        <ChevronDown aria-hidden className="text-muted-foreground size-4 shrink-0" />
      </button>
      <DropdownMenu
        acik={open}
        kapat={() => setOpen(false)}
        anchor={button}
        alignment="sag"
        direction="asagi"
        width={176}
        etiket={label}
        ogeler={WORKER_MODEL_KEYS.map((k) => ({ id: k, etiket: name(k), selected: k === value }))}
        onSelect={(id) => id !== value && onSelect(id as WorkerModelKey)}
      />
    </>
  );
}

export function TeamSection({
  setup,
  coordinatorName,
}: {
  setup: SetupView;
  coordinatorName: string;
}) {
  const t = settingsText.team;
  const s = settingsText.sections.team;
  const [state, track] = useSaveState();
  const roles = Object.keys(setup.teamNames);
  const recommendation = useRecommendation(setup.workerCount);
  const roleName = useRoleName();
  useLeavingPoll();
  const leaving = useLeavingRoles().filter((id) => !roles.includes(id));
  const sameName = (a: string, b: string) =>
    a.trim().toLocaleLowerCase("tr-TR") === b.trim().toLocaleLowerCase("tr-TR");

  const setCount = (n: number) => void track(patchSetup({ workerCount: n }));
  return (
    <>
      <SectionHeader title={s.title} lead={s.lead} />
      <Group
        note={
          leaving.length > 0
            ? t.leaving(leaving.map((id) => roleName(id) || id).join(", "))
            : undefined
        }
      >
        <Row label={t.count} hint={t.countHint}>
          <SaveIndicator state={state} />
          <CountStepper
            value={setup.workerCount}
            disabled={state === "saving"}
            onChange={setCount}
          />
        </Row>
        {recommendation && (
          <Row
            label={t.recommended(recommendation.count)}
            hint={recommendationReason(recommendation)}
          >
            {recommendation.count !== setup.workerCount && (
              <Button
                variant="outline"
                size="sm"
                disabled={state === "saving"}
                onClick={() => setCount(recommendation.count)}
              >
                {t.apply}
              </Button>
            )}
          </Row>
        )}
        <ChecklistRow />
      </Group>
      <Group title={t.members}>
        <Row
          label={coordinatorName}
          hint={t.coordinatorHint}
          leading={<Avatar name={coordinatorName} muted />}
        />
        {roles.map((role) => {
          const n = Number(/\d+$/.exec(role)?.[0] ?? 0);
          const name = setup.teamNames[role]!;
          return (
            <Row key={role} label={t.worker(n)} hint={`@${role}`} leading={<Avatar name={name} />}>
              <TextField
                label={t.worker(n)}
                value={name}
                required
                requiredMessage={t.required}
                maxLength={40}
                width="w-40"
                validate={(v) =>
                  roles.some((r) => r !== role && sameName(setup.teamNames[r]!, v))
                    ? t.duplicate
                    : null
                }
                onSave={(v) => patchSetup({ teamNames: { [role]: v } })}
              />
              <ModelSelect
                role={role}
                label={`${name} · ${t.model}`}
                value={setup.teamModels[role] ?? "opus"}
                onSelect={(key) => void track(patchSetup({ teamModels: { [role]: key } }))}
              />
            </Row>
          );
        })}
      </Group>
    </>
  );
}
