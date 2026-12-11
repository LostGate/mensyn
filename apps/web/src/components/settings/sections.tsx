"use client";

// Ayarlar sayfasının profil dışındaki bölümleri. Her bölüm kendi kaynağına yazar: kurulum (/api/setup),
// günlük özet (/api/daily-summary/settings), cihazdaki ses ve bildirim tercihleri, tema (tarayıcı).
import {
  AppWindow,
  AudioLines,
  Check,
  Clock,
  Copy,
  Globe,
  Languages,
  Mic,
  Monitor,
  Newspaper,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { SetupView } from "@workspace/shared";
import { usePushState } from "@/components/push-toggle";
import { PlaybackSettings } from "@/components/voice/playback-setting";
import { SpeakerSettings } from "@/components/voice/speaker-setting";
import { useVoiceMode, useVoiceFeatures } from "@/components/voice/voice-mode-provider";
import { DIAGNOSTICS_KEY } from "@/components/voice/use-speech-mode";
import { Button } from "@/components/ui/button";
import { LANGUAGE_NAMES, LANGUAGES, type Language } from "@/lib/language";
import { settingsText } from "@/lib/strings-settings";
import type { ThemeSelection } from "@/lib/theme";
import { selectTheme, useThemeSelection } from "@/lib/use-theme";
import { cn } from "@/lib/utils";
import {
  Group,
  IconTile,
  Keys,
  Row,
  SaveIndicator,
  SectionHeader,
  Segmented,
  Switch,
  TextField,
  inputClass,
  useSaveState,
} from "./controls";
import { CardViewChooser } from "./card-view-section";
import { HOURS, TimePicker } from "./time-picker";
import { patchSetup } from "./use-setup";

const save = (patch: Parameters<typeof patchSetup>[0]) => patchSetup(patch);

// ---------------------------------------------------------------------------------------------

export function IdentitySection({ setup }: { setup: SetupView }) {
  const t = settingsText.identity;
  const s = settingsText.sections.identity;
  return (
    <>
      <SectionHeader title={s.title} lead={s.lead} />
      <Group>
        <Row label={t.name} hint={t.nameHint}>
          <TextField
            label={t.name}
            value={setup.ownerName}
            required
            requiredMessage={t.required}
            onSave={(ownerName) => save({ ownerName })}
          />
        </Row>
        <Row label={t.addressAs} hint={t.addressAsHint}>
          <TextField
            label={t.addressAs}
            value={setup.addressAs}
            placeholder={setup.ownerName}
            onSave={(addressAs) => save({ addressAs })}
          />
        </Row>
        <Row label={t.title} hint={t.titleHint}>
          <TextField
            label={t.title}
            value={setup.title}
            maxLength={80}
            onSave={(title) => save({ title })}
          />
        </Row>
      </Group>
    </>
  );
}

// ---------------------------------------------------------------------------------------------

export function LanguageSection({ setup }: { setup: SetupView }) {
  const t = settingsText.language;
  const s = settingsText.sections.language;
  const [state, track] = useSaveState();
  const [value, setValue] = useState<Language>(setup.language);
  const choose = async (language: Language) => {
    setValue(language);
    const ok = await track(save({ language }));
    // Metinler sayfa yüklenirken seçilir: yeni dil ancak yeniden yüklemeyle tümüyle geçer.
    if (ok) window.location.reload();
    else setValue(setup.language);
  };
  return (
    <>
      <SectionHeader title={s.title} lead={s.lead} />
      <Group>
        <Row label={t.label} hint={t.hint} leading={<IconTile icon={Languages} />}>
          <SaveIndicator state={state} />
          <Segmented
            label={t.label}
            value={value}
            disabled={state === "saving"}
            onChange={(v) => void choose(v)}
            options={LANGUAGES.map((d) => ({ id: d, label: LANGUAGE_NAMES[d], lang: d }))}
          />
        </Row>
      </Group>
    </>
  );
}

// ---------------------------------------------------------------------------------------------

interface Daily {
  enabled: boolean;
  time: string;
}

export function DailySection() {
  const t = settingsText.daily;
  const s = settingsText.sections.daily;
  const [daily, setDaily] = useState<Daily | null>(null);
  const [failed, setFailed] = useState(false);
  const [state, track] = useSaveState();

  useEffect(() => {
    let off = false;
    fetch("/api/daily-summary/settings", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Daily>) : Promise.reject(new Error())))
      .then((d) => !off && setDaily(d))
      .catch(() => !off && setFailed(true));
    return () => {
      off = true;
    };
  }, []);

  const update = (change: Partial<Daily>) => {
    if (!daily) return;
    const prev = daily;
    setDaily({ ...daily, ...change });
    void track(
      fetch("/api/daily-summary/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(change),
      })
        .then((r) => (r.ok ? (r.json() as Promise<Daily>) : Promise.reject(new Error())))
        .then(setDaily)
        .catch((e: unknown) => {
          setDaily(prev);
          throw e;
        }),
    );
  };

  const hours = daily && !HOURS.includes(daily.time) ? [...HOURS, daily.time].sort() : HOURS;

  return (
    <>
      <SectionHeader title={s.title} lead={s.lead} aside={<SaveIndicator state={state} />} />
      {failed && <p className="text-muted-foreground text-[14px]">{settingsText.loadFailed}</p>}
      {!daily && !failed && <RowsSkeleton rows={2} />}
      {daily && (
        <Group>
          <Row label={t.toggle} hint={t.toggleHint} leading={<IconTile icon={Newspaper} />}>
            <Switch
              label={t.toggle}
              checked={daily.enabled}
              onChange={(enabled) => update({ enabled })}
            />
          </Row>
          <Row
            label={<span id="settings-daily-time">{t.time}</span>}
            hint={t.timeHint}
            leading={<IconTile icon={Clock} />}
          >
            <div
              className={cn(!daily.enabled && "pointer-events-none opacity-40")}
              aria-disabled={!daily.enabled}
            >
              <TimePicker
                labelId="settings-daily-time"
                deger={daily.time}
                secenekler={hours}
                onSec={(time) => update({ time })}
                dugmeSinifi="border-border-strong bg-background h-8 w-24 justify-between rounded-lg border pl-3 text-[14px] hover:bg-background hover:border-(--subtle-foreground)"
              />
            </div>
          </Row>
        </Group>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------------------------

function useLocalFlag(key: string): [boolean, (v: boolean) => void] {
  const [v, setV] = useState(() => {
    try {
      return window.localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  const set = (next: boolean) => {
    setV(next);
    try {
      window.localStorage.setItem(key, next ? "1" : "0");
    } catch {
      // depolama kapalı
    }
  };
  return [v, set];
}

export function VoiceSection() {
  const t = settingsText.voice;
  const s = settingsText.sections.voice;
  const { sesliMod } = useVoiceFeatures();
  return (
    <>
      <SectionHeader title={s.title} lead={s.lead} />
      <Group title={t.dictationGroup}>
        <Row label={t.dictation} hint={t.dictationHint} leading={<IconTile icon={Mic} />}>
          <Keys keys={["Ctrl", "Shift", settingsText.shortcuts.space]} />
        </Row>
      </Group>
      {sesliMod ? (
        <VoiceModeSettings />
      ) : (
        <Group title={t.voiceGroup}>
          <Row label={t.voiceOff} hint={t.voiceOffHint} leading={<IconTile icon={AudioLines} />} />
        </Group>
      )}
    </>
  );
}

function VoiceModeSettings() {
  const t = settingsText.voice;
  const ses = useVoiceMode();
  const [diag, setDiag] = useLocalFlag(DIAGNOSTICS_KEY);
  return (
    <>
      {/* Oynatma ve konuşmacı bileşenleri kendi düzenleriyle gelir (sohbetteki ses panelinin aynısı). */}
      <Group title={t.playbackGroup} note={t.deviceNote}>
        <div className="flex flex-col gap-3 px-4 py-4 text-[14px]">
          <PlaybackSettings ses={ses} />
        </div>
      </Group>
      <Group title={t.speakerGroup}>
        <div className="flex flex-col gap-3 px-4 py-4 text-[14px]">
          <SpeakerSettings ses={ses} />
        </div>
        <Row label={t.diagnostics}>
          <Switch label={t.diagnostics} checked={diag} onChange={setDiag} />
        </Row>
      </Group>
    </>
  );
}

// ---------------------------------------------------------------------------------------------

/** Electron ön yükleyicisinin köprüsü varsa masaüstü uygulamasındayız. */
function useDesktopApp(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => typeof (window as { workspaceMasaustu?: unknown }).workspaceMasaustu === "object",
    () => false,
  );
}

export function StatusText({
  tone = "muted",
  children,
}: {
  tone?: "on" | "muted" | "warn";
  children: ReactNode;
}) {
  return (
    <span className="text-muted-foreground inline-flex items-center gap-2 text-[13px] leading-5">
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          tone === "on"
            ? "bg-status-done"
            : tone === "warn"
              ? "bg-status-waiting"
              : "bg-subtle-foreground",
        )}
      />
      {children}
    </span>
  );
}

export function NotificationsSection() {
  const t = settingsText.notifications;
  const s = settingsText.sections.notifications;
  const desktop = useDesktopApp();
  const [push, enablePush] = usePushState();
  const [failed, setFailed] = useState(false);

  const enable = async () => {
    setFailed(false);
    await enablePush();
    // Hata olursa durum "kapali"ya döner; kullanıcıya kısa uyarı.
    if (typeof Notification !== "undefined" && Notification.permission !== "granted")
      setFailed(true);
  };

  return (
    <>
      <SectionHeader title={s.title} lead={s.lead} />
      <Group>
        <Row label={t.desktop} hint={t.desktopHint} leading={<IconTile icon={Monitor} />}>
          {desktop ? (
            <StatusText tone="on">{t.desktopOn}</StatusText>
          ) : (
            <StatusText>{t.desktopOnlyApp}</StatusText>
          )}
        </Row>
        <Row
          label={t.push}
          hint={push === "engelli" ? t.pushBlockedHint : failed ? t.pushFailed : t.pushHint}
          leading={<IconTile icon={Smartphone} />}
        >
          {push === "acik" && <StatusText tone="on">{t.pushOn}</StatusText>}
          {push === "engelli" && <StatusText tone="warn">{t.pushBlocked}</StatusText>}
          {push === "yok" && <StatusText>{t.pushUnsupported}</StatusText>}
          {(push === "kapali" || push === "calisiyor") && (
            <Button
              variant="outline"
              size="sm"
              disabled={push === "calisiyor"}
              onClick={() => void enable()}
            >
              {push === "calisiyor" ? t.pushWorking : t.pushEnable}
            </Button>
          )}
        </Row>
      </Group>
    </>
  );
}

// ---------------------------------------------------------------------------------------------

interface RemoteInfo {
  available: boolean;
  address: string | null;
  allowed: string[];
  configured: boolean;
}

export function RemoteSection() {
  const t = settingsText.remote;
  const s = settingsText.sections.remote;
  const [info, setInfo] = useState<RemoteInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const host = useSyncExternalStore(
    () => () => {},
    () => window.location.hostname,
    () => "",
  );
  const local = host === "127.0.0.1" || host === "localhost" || host === "";

  useEffect(() => {
    let off = false;
    fetch("/api/remote", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<RemoteInfo>) : Promise.reject(new Error())))
      .then((i) => !off && setInfo(i))
      .catch(() => !off && setFailed(true));
    return () => {
      off = true;
    };
  }, []);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // pano izni yok
    }
  };

  return (
    <>
      <SectionHeader title={s.title} lead={s.lead} />
      {failed && <p className="text-muted-foreground text-[14px]">{settingsText.loadFailed}</p>}
      {!info && !failed && <RowsSkeleton rows={3} />}
      {info && (
        <>
          <Group>
            {info.available && info.address ? (
              <Row label={t.address} hint={t.addressHint} leading={<IconTile icon={Globe} />} stack>
                <div className="flex w-full items-center gap-2">
                  <input
                    readOnly
                    value={info.address}
                    aria-label={t.address}
                    onFocus={(e) => e.currentTarget.select()}
                    className={cn(
                      inputClass,
                      "text-foreground-soft min-w-0 flex-1 font-mono text-[13px]",
                    )}
                  />
                  <Button variant="outline" size="sm" onClick={() => void copy(info.address!)}>
                    {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                    {copied ? t.copied : t.copy}
                  </Button>
                </div>
              </Row>
            ) : (
              <Row
                label={t.noTailscale}
                hint={t.noTailscaleHint}
                leading={<IconTile icon={Globe} />}
              >
                <StatusText tone="warn">{t.noTailscale}</StatusText>
              </Row>
            )}
            {info.allowed.length > 0 && (
              <Row
                label={t.allowed}
                hint={info.configured ? t.allowedHint : t.allowedOwner}
                leading={<IconTile icon={ShieldCheck} />}
              >
                <span className="flex max-w-72 flex-wrap justify-end gap-2">
                  {info.allowed.map((a) => (
                    <span
                      key={a}
                      className="bg-muted text-foreground-soft inline-flex h-6 items-center rounded-md px-2 text-[13px] leading-5"
                    >
                      {a}
                    </span>
                  ))}
                </span>
              </Row>
            )}
          </Group>
          <Group>
            <Row label={t.thisWindow} leading={<IconTile icon={AppWindow} />}>
              <StatusText tone="on">{local ? t.local : t.remoteVia(host)}</StatusText>
            </Row>
          </Group>
        </>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------------------------

/** Seçicideki sıra: Sistem, açık temalar, koyu temalar, Yüksek Kontrast. */
const THEME_ORDER = ["sistem", "acik", "kagit", "koyu", "oled", "gece", "kontrast"] as const;

/**
 * Küçük uygulama önizlemesi: kenar çubuğu, kullanıcı balonu, cevap satırları, ekip kartı ve gönder
 * düğmesi. Renkler [data-onizleme] kapsamındaki gerçek tema belirteçlerinden (globals.css) gelir.
 */
function ThemePreview({
  theme,
  className,
}: {
  theme: Exclude<ThemeSelection, "sistem">;
  className?: string;
}) {
  return (
    <div
      data-onizleme={theme}
      className={cn("bg-background flex h-full gap-2 p-3", className)}
      aria-hidden
    >
      <div className="bg-sidebar border-border flex w-12 flex-col gap-1.5 rounded-md border p-1.5">
        <span className="bg-sidebar-active h-1.5 w-8 rounded-full" />
        <span className="bg-muted-foreground/45 h-1.5 w-7 rounded-full" />
        <span className="bg-muted-foreground/45 h-1.5 w-6 rounded-full" />
        <span className="bg-brand-strong mt-auto size-2 rounded-full" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="bg-bubble ml-auto h-3 w-12 rounded-md" />
        <span className="bg-foreground h-1.5 w-20 rounded-full" />
        <span className="bg-muted-foreground h-1.5 w-16 rounded-full" />
        <div className="bg-terminal-bg flex items-center gap-1 rounded-md px-1.5 py-1 ring-1 ring-(color:--terminal-halka) ring-inset">
          <span className="bg-terminal-calisiyor size-1.5 rounded-full" />
          <span className="bg-terminal-fg/80 h-1 w-8 rounded-full" />
          <span className="bg-status-done ml-auto size-1.5 rounded-full" />
        </div>
        <div className="bg-input border-border-input mt-auto flex h-4 items-center rounded-md border pr-0.5">
          <span className="bg-brand-strong ml-auto h-3 w-3 rounded-[3px]" />
        </div>
      </div>
    </div>
  );
}

export function ThemeSection() {
  const t = settingsText.theme;
  const s = settingsText.sections.theme;
  const choice = useThemeSelection();
  return (
    <>
      <SectionHeader title={s.title} lead={s.lead} />
      <div
        role="radiogroup"
        aria-label={s.title}
        className="grid grid-cols-[repeat(auto-fill,minmax(176px,1fr))] gap-3"
      >
        {THEME_ORDER.map((id) => {
          const selected = choice === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => selectTheme(id)}
              className={cn(
                "bg-card focus-visible:ring-ring basilir group flex flex-col overflow-hidden rounded-xl border text-left outline-none focus-visible:ring-2",
                selected
                  ? "border-ring ring-ring/30 ring-1"
                  : "border-border hover:border-border-strong",
              )}
            >
              <div className="relative h-28">
                {id === "sistem" ? (
                  <>
                    <ThemePreview theme="acik" className="absolute inset-0" />
                    {/* Sağ yarı koyu: cihaz ayarına göre ikisinden biri. */}
                    <ThemePreview
                      theme="koyu"
                      className="absolute inset-0 [clip-path:polygon(58%_0,100%_0,100%_100%,42%_100%)]"
                    />
                  </>
                ) : (
                  <ThemePreview theme={id} />
                )}
              </div>
              <div className="border-border flex items-center gap-3 border-t px-3 py-3">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-[14px] leading-5">{t.names[id]}</span>
                  <span className="text-muted-foreground text-[13px] leading-5">{t.hints[id]}</span>
                </span>
                {selected && (
                  <Check className="text-ring size-4 shrink-0" strokeWidth={2} aria-hidden />
                )}
              </div>
            </button>
          );
        })}
      </div>
      <CardViewChooser />
    </>
  );
}

// ---------------------------------------------------------------------------------------------

export function Avatar({ name, muted = false }: { name: string; muted?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold",
        muted ? "bg-muted text-muted-foreground" : "bg-avatar text-sidebar",
      )}
    >
      {name.slice(0, 1).toLocaleUpperCase()}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------

export function ShortcutsSection() {
  const t = settingsText.shortcuts;
  const s = settingsText.sections.shortcuts;
  const groups: { title: string; items: { label: string; keys: string[][] }[] }[] = [
    {
      title: t.general,
      items: [
        { label: t.openSettings, keys: [["Ctrl", ","]] },
        { label: t.closeSettings, keys: [["Esc"]] },
      ],
    },
    {
      title: t.chat,
      items: [
        { label: t.send, keys: [["Enter"]] },
        { label: t.newLine, keys: [["Shift", "Enter"]] },
        { label: t.attach, keys: [["Ctrl", "U"]] },
        { label: t.stop, keys: [["Esc"]] },
        { label: t.dictation, keys: [["Ctrl", "Shift", t.space]] },
      ],
    },
    {
      title: t.files,
      items: [
        { label: t.navigate, keys: [[t.arrows]] },
        { label: t.quickLook, keys: [[t.space]] },
        { label: t.fullScreen, keys: [["Enter"]] },
        {
          label: t.select,
          keys: [
            ["Shift", t.click],
            ["Ctrl", t.click],
          ],
        },
        { label: t.remove, keys: [["Delete"]] },
        { label: t.close, keys: [["Esc"]] },
      ],
    },
  ];
  return (
    <>
      <SectionHeader title={s.title} lead={s.lead} />
      {groups.map((g) => (
        <Group key={g.title} title={g.title}>
          {g.items.map((it) => (
            <Row key={it.label} label={it.label}>
              {it.keys.map((k, i) => (
                <Keys key={i} keys={k} />
              ))}
            </Row>
          ))}
        </Group>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------------------------

export function RowsSkeleton({ rows }: { rows: number }) {
  return (
    <div
      className="border-border divide-border overflow-hidden rounded-xl border [&>*+*]:border-t"
      aria-label={settingsText.loading}
    >
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-14 items-center gap-4 px-4">
          <span className="bg-muted h-3 w-40 animate-pulse rounded-full" />
          <span className="bg-muted ml-auto h-6 w-20 animate-pulse rounded-md" />
        </div>
      ))}
    </div>
  );
}
