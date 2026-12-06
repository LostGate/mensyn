"use client";

// Ayarlar sayfası (Claude Code / Claude Desktop ayarları düzeni): pencerenin tamamını kaplar; solda
// geri düğmesi ve gruplu kategori listesi, sağda seçili kategorinin içeriği. Kategori adresteki
// `?section=` ile tutulur, geçiş anında olur (sayfa yeniden çizilmez). Esc ya da Geri uygulamaya döner;
// profilde kaydedilmemiş değişiklik varsa önce sorar.
import {
  AtSign,
  Bell,
  ChevronLeft,
  Globe,
  Keyboard,
  Languages,
  Mic,
  Newspaper,
  Package,
  Palette,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useVisibleSetup } from "@/components/first-setup";
import { Button } from "@/components/ui/button";
import { settingsText } from "@/lib/strings-settings";
import { cn } from "@/lib/utils";
import { ProfileSection, type ProfileDraft } from "./profile-section";
import {
  DailySection,
  IdentitySection,
  LanguageSection,
  NotificationsSection,
  RemoteSection,
  RowsSkeleton,
  ShortcutsSection,
  ThemeSection,
  VoiceSection,
} from "./sections";
import type { SectionId } from "./section-ids";
import { TeamSection } from "./team-section";
import { VersionSection } from "./version-section";
import { useSetup } from "./use-setup";

export const NAV: {
  group: keyof typeof settingsText.groups;
  items: { id: SectionId; Icon: LucideIcon }[];
}[] = [
  {
    group: "personal",
    items: [
      { id: "profile", Icon: UserRound },
      { id: "identity", Icon: AtSign },
    ],
  },
  {
    group: "app",
    items: [
      { id: "language", Icon: Languages },
      { id: "theme", Icon: Palette },
      { id: "notifications", Icon: Bell },
      { id: "shortcuts", Icon: Keyboard },
      { id: "version", Icon: Package },
    ],
  },
  {
    group: "team",
    items: [
      { id: "team", Icon: Users },
      { id: "daily", Icon: Newspaper },
    ],
  },
  {
    group: "connection",
    items: [
      { id: "voice", Icon: Mic },
      { id: "remote", Icon: Globe },
    ],
  },
];

const yaziyor = (el: EventTarget | null) =>
  el instanceof HTMLElement && !!el.closest("input, textarea, select, [contenteditable='true']");

export function SettingsView({ initial }: { initial: SectionId }) {
  const t = settingsText;
  const router = useRouter();
  const [section, setSection] = useState<SectionId>(initial);
  const [leaving, setLeaving] = useState(false);
  const draft = useRef<ProfileDraft | null>(null);
  const pendingSection = useRef<SectionId | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const { state, reload } = useSetup();
  const coordinatorName = useVisibleSetup()?.ekip.adlar.koordinator ?? t.team.coordinator;

  const onDraftChange = useCallback((d: ProfileDraft | null) => {
    draft.current = d;
  }, []);

  const exit = useCallback(() => {
    // Uygulamanın içinden gelindiyse oraya dönülür (açık proje ve kaydırma korunur), yoksa ana sayfa.
    const icerden =
      document.referrer && new URL(document.referrer).origin === window.location.origin;
    if (icerden && window.history.length > 1) router.back();
    else router.push("/");
  }, [router]);

  const requestExit = useCallback(() => {
    if (draft.current?.dirty) setLeaving(true);
    else exit();
  }, [exit]);

  const go = (id: SectionId) => {
    if (id === section) return;
    // Profil taslağı kaybolmasın: bölüm değişmeden önce sorulur.
    if (section === "profile" && draft.current?.dirty) {
      pendingSection.current = id;
      setLeaving(true);
      return;
    }
    setSection(id);
  };

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("section", section);
    window.history.replaceState(window.history.state, "", url);
    mainRef.current?.scrollTo({ top: 0 });
  }, [section]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || yaziyor(e.target) || leaving) return;
      if (document.querySelector("[role='listbox'], [role='menu']")) return;
      e.preventDefault();
      requestExit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestExit, leaving]);

  const leaveResolved = (action: "stay" | "discard" | "save") => {
    const next = pendingSection.current;
    const finish = () => {
      setLeaving(false);
      pendingSection.current = null;
      if (next) setSection(next);
      else exit();
    };
    if (action === "stay") {
      setLeaving(false);
      pendingSection.current = null;
    } else if (action === "discard") finish();
    else void draft.current?.save().then((ok) => ok && finish());
  };

  const setupContent = () => {
    if (state.status === "loading") return <RowsSkeleton rows={3} />;
    if (state.status === "error")
      return (
        <div className="text-muted-foreground flex items-center gap-3 text-[14px]">
          {t.loadFailed}
          <Button variant="outline" size="sm" onClick={reload}>
            {t.retry}
          </Button>
        </div>
      );
    const setup = state.setup;
    if (section === "identity") return <IdentitySection setup={setup} />;
    if (section === "language") return <LanguageSection setup={setup} />;
    return <TeamSection setup={setup} coordinatorName={coordinatorName} />;
  };

  const content = () => {
    switch (section) {
      case "profile":
        return <ProfileSection onDraftChange={onDraftChange} />;
      case "identity":
      case "language":
      case "team":
        return setupContent();
      case "daily":
        return <DailySection />;
      case "voice":
        return <VoiceSection />;
      case "notifications":
        return <NotificationsSection />;
      case "remote":
        return <RemoteSection />;
      case "theme":
        return <ThemeSection />;
      case "shortcuts":
        return <ShortcutsSection />;
      case "version":
        return <VersionSection />;
    }
  };

  const wide = section === "profile";

  return (
    <div
      className="bg-background text-foreground flex h-dvh overflow-hidden max-md:flex-col"
      data-settings
    >
      <aside className="bg-sidebar border-border flex w-[248px] shrink-0 flex-col border-r px-2 pt-[calc(var(--guvenli-ust)+12px)] pb-3 max-md:w-full max-md:border-r-0 max-md:border-b max-md:pb-2">
        <button
          type="button"
          onClick={requestExit}
          title={t.backHint}
          aria-label={t.backHint}
          className="basilir hover:bg-sidebar-hover focus-visible:ring-ring flex h-9 items-center gap-2 self-start rounded-lg pr-3 pl-2 outline-none focus-visible:ring-2"
        >
          <ChevronLeft
            className="text-muted-foreground size-[18px]"
            strokeWidth={1.75}
            aria-hidden
          />
          <span className="text-[15px] leading-6 font-medium">{t.title}</span>
        </button>
        <nav
          aria-label={t.title}
          className="mt-3 flex flex-col gap-4 overflow-y-auto max-md:mt-1 max-md:flex-row max-md:gap-1 max-md:overflow-x-auto"
        >
          {NAV.map(({ group, items }) => (
            <div key={group} className="flex flex-col gap-px max-md:flex-row max-md:gap-1">
              <div className="text-subtle-foreground px-3 pb-1 text-[12px] leading-5 font-[520] max-md:hidden">
                {t.groups[group]}
              </div>
              {items.map(({ id, Icon }) => {
                const active = id === section;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => go(id)}
                    aria-current={active ? "page" : undefined}
                    data-settings-nav={id}
                    className={cn(
                      "basilir focus-visible:ring-ring flex h-8 shrink-0 items-center gap-3 rounded-lg px-3 text-left text-[14px] leading-5 outline-none focus-visible:ring-2",
                      active
                        ? "bg-sidebar-active text-foreground font-[435]"
                        : "text-foreground-soft hover:bg-sidebar-hover hover:text-foreground",
                    )}
                  >
                    <Icon
                      className={cn(
                        "size-4 shrink-0",
                        active ? "text-foreground" : "text-muted-foreground",
                      )}
                      strokeWidth={1.75}
                      aria-hidden
                    />
                    <span className="truncate">{t.sections[id].nav}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>

      <main
        ref={mainRef}
        className={cn(
          "min-w-0 flex-1",
          wide ? "flex flex-col overflow-hidden" : "overflow-y-auto [scrollbar-gutter:stable]",
        )}
      >
        <div
          key={section}
          className={cn(
            "animate-fade-in mx-auto w-full px-10 pt-[calc(var(--guvenli-ust)+40px)] max-md:px-5 max-md:pt-6",
            wide ? "flex min-h-0 max-w-[880px] flex-1 flex-col pb-6" : "max-w-[680px] pb-24",
          )}
        >
          {content()}
        </div>
      </main>

      {leaving && <LeaveDialog onResolve={leaveResolved} />}
    </div>
  );
}

function LeaveDialog({ onResolve }: { onResolve: (a: "stay" | "discard" | "save") => void }) {
  const t = settingsText.profile;
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onResolve("stay");
      }}
      className="bg-popover text-foreground border-popover-border shadow-pop m-auto w-[400px] max-w-[calc(100vw-32px)] rounded-xl border p-5 backdrop:bg-black/40"
      aria-labelledby="settings-leave-title"
    >
      <h2 id="settings-leave-title" className="text-[15px] leading-6 font-medium">
        {t.leaveTitle}
      </h2>
      <p className="text-muted-foreground mt-1 text-[14px] leading-5">{t.leaveBody}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => onResolve("stay")}>
          {t.leaveStay}
        </Button>
        <Button variant="outline" size="sm" onClick={() => onResolve("discard")}>
          {t.leaveDiscard}
        </Button>
        <Button variant="primary" size="sm" autoFocus onClick={() => onResolve("save")}>
          {t.save}
        </Button>
      </div>
    </dialog>
  );
}
