// Uygulama kabuğu. Solda daraltılabilir kenar çubuğu (gezinme, projeler,
// altta profil menüsü), sağda içerik. Telefonda (mobil) ince üst şerit (ad + profil) ve altta
// sekme çubuğu; çentik ve alt çubuk için safe-area boşlukları, yükseklik klavyeye göre (--app-h).
// Ortak yerleşimde (app/(kabuk)/layout.tsx) bir kez kurulur: gezinmede kenar çubuğu yerinde kalır,
// yalnız içerik değişir. Vurgulu sayfa ve seçili proje adresten çıkarılır (lib/kabuk-ayari.ts).
"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, useLayoutEffect, useState } from "react";
import {
  AppWindow,
  Brain,
  ChevronLeft,
  Clapperboard,
  FolderOpen,
  MessageCircle,
  SquareKanban,
  UsersRound,
} from "lucide-react";
import type { Project } from "@workspace/db";
import type { ExternalApp } from "@/lib/external-app";
import { select } from "@/lib/language";
import { isGeneralCoordinator } from "@workspace/shared";
import { shellSetting, type ShellPage } from "@/lib/shell-settings";
import { texts } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { ShutdownButton } from "@/components/team/shutdown-button";
import { BackgroundSummary } from "./background-summary";
import { TitleCounter } from "./title-counter";
import { NewDeliveriesDot } from "./deliveries/new-deliveries-dot";
import { ExternalAppButton } from "./external-app-button";
import { UpdateButton } from "./update-button";
import { MobileProjects } from "./mobile-projects";
import { MobileLanes } from "./mobile-strips";
import { NavIndicator } from "./nav-indicator";
import { NavItem } from "./nav-item";
import { TabWaiting } from "./nav-pending";
import { NewProjectButton } from "./new-project";
import { PanelDivider } from "./panel-divider";
import { ProjectList } from "./project-list";
import { MeetingBadge } from "./meeting-badge";
import { ProfileMenu, SidebarToggle } from "./sidebar-controls";
import { ThemeButton } from "./theme-button";
import { SettingsShortcut } from "./settings/settings-shortcut";

export interface ShellProps {
  projects: Project[];
  coordinatorDown: boolean;
  /** Toplantı: kullanıcıyı bekleyen sayısı (onay kartları dahil), ilk boyama için; rozet canlı güncellenir. */
  waiting: number;
  /** İlk açılışta "/" sayfasının ?proje= yoksa gösterdiği proje (sunucu: çerez + geliş yeri). */
  firstChatSelection: string | null;
  /** Bu bilgisayarda kısayolu bulunan dış uygulamalar; boşsa kenar çubuğunda kısayol grubu hiç çıkmaz. */
  externalApps?: ExternalApp[];
  children: React.ReactNode;
}

const iconClass = "size-4 shrink-0";

/** Kenar çubuğu sayfa öğelerinin sırası (NavItem sira ile aynı). */
const PAGE_ORDER: string[] = ["sohbet", "toplanti", "yapilacaklar", "dosyalar", "beyin"];

/**
 * Telefonda alt sekme çubuğu: beş sayfa, her biri en az 44 px; klavye açıkken gizli. Telefon
 * yatayken yükseklik değerli: sol kenarda yalnız ikonlu ince dikey ray (safe-area-left dahil).
 */
function MobileTabs({
  current,
  waiting,
}: {
  current: ShellPage;
  /** Toplantı: kullanıcıyı bekleyen sayısı (onay kartları dahil). */
  waiting: number;
}) {
  const t = texts.upper;
  const items = [
    { id: "sohbet", href: "/", label: t.sohbet, Icon: MessageCircle },
    { id: "toplanti", href: "/toplanti", label: t.toplanti, Icon: UsersRound, toplanti: true },
    { id: "yapilacaklar", href: "/yapilacaklar", label: t.yapilacaklar, Icon: SquareKanban },
    { id: "dosyalar", href: "/dosyalar", label: t.dosyalar, Icon: FolderOpen, dot: true },
    { id: "beyin", href: "/beyin", label: t.beyin, Icon: Brain },
  ] as const;
  return (
    <nav
      aria-label={t.browsing}
      className="mobil-sekmeler bg-background klavye:hidden order-last hidden shrink-0 border-t pb-[env(safe-area-inset-bottom)] mobil:flex yatay:order-first yatay:w-[calc(3.5rem+env(safe-area-inset-left))] yatay:flex-col yatay:justify-center yatay:gap-1 yatay:border-t-0 yatay:border-r yatay:pl-[env(safe-area-inset-left)]"
    >
      {items.map((it) => {
        const active = current === it.id;
        return (
          <Link
            key={it.id}
            href={it.href}
            aria-current={active ? "page" : undefined}
            className="relative flex min-h-[52px] min-w-11 flex-1 flex-col items-center justify-center gap-1 pt-2 pb-1 text-[11px] leading-none font-medium yatay:flex-none yatay:py-0"
          >
            {/* Dokunulduğu anda sekme seçili görünür (globals.css .mobil-sekmeler); sayfa sonra gelir. */}
            <TabWaiting />
            <span className="sekme-ikon relative">
              <it.Icon className="size-6" strokeWidth={1.75} aria-hidden />
              {"toplanti" in it && (
                <MeetingBadge
                  baslangic={waiting}
                  className="absolute -top-1.5 -right-2.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[11px] font-semibold"
                />
              )}
              {"dot" in it && !active && (
                <span className="absolute -top-0.5 -right-1.5">
                  <NewDeliveriesDot />
                </span>
              )}
            </span>
            <span className="max-w-full truncate px-0.5 yatay:sr-only">{it.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

const ChatProjectSetting = createContext<(slug: string | null) => void>(() => {});

/**
 * Sohbet sayfası gösterdiği projeyi kabuğa bildirir (?proje= yokken son proje çerezine ve geliş yerine
 * göre sunucu seçer). Boyamadan önce uygulanır; kenar çubuğu sayfayla aynı karede güncellenir.
 */
export function NotifyChatProject({ slug }: { slug: string | null }) {
  const notify = useContext(ChatProjectSetting);
  useLayoutEffect(() => notify(slug), [notify, slug]);
  return null;
}

export function AppShell({
  projects: allProjects,
  coordinatorDown,
  waiting,
  firstChatSelection,
  externalApps = [],
  children,
}: ShellProps) {
  const t = texts.upper;
  const path = usePathname();
  const q = useSearchParams();
  // İlk boyamada sunucunun seçimi (layout), sonra sohbet sayfasının bildirdiği.
  const [chatSelection, setChatSelection] = useState(firstChatSelection);
  const {
    current,
    base,
    projectFilter,
    noMobileProjectStrip,
    back,
    proje: project,
  } = shellSetting(path, new URLSearchParams(q.toString()), chatSelection);
  const activeSlug = project && allProjects.some((p) => p.slug === project) ? project : undefined;
  // Ayrı koordinatörü olmayan proje (Workspace) kenar çubuğunda yok; işleri "Tüm projeler"de yürür.
  const projects = allProjects.filter((p) => !isGeneralCoordinator(p.slug));
  const projectHref = (slug?: string) => (slug ? `${base}?proje=${slug}` : base);
  const showProjects = current === "sohbet" || projectFilter;
  // Telefon üst şeridi: sekmenin adı (yerel uygulamalardaki gibi); sekme dışı sayfada uygulama adı.
  const mobileTitle = current === "none" ? texts.appName : t[current];

  return (
    <ChatProjectSetting.Provider value={setChatSelection}>
      <TitleCounter baslangic={waiting} />
      <SettingsShortcut />
      <div className="bg-background relative flex h-[var(--app-h,100dvh)] overflow-hidden mobil:flex-col mobil:pr-[env(safe-area-inset-right)] mobil:pl-[env(safe-area-inset-left)] yatay:flex-row yatay:pl-0">
        {/* Aç/kapa (sidebar-controls): yalnız bu kutunun genişliği kayar; içi sabit genişlikte kalır,
          sağdaki sütun tıklama anında son boyutuna bir kez yerleşir (her karede yeniden yerleşim yok). */}
        <aside
          data-kenar
          className="bg-sidebar collapsed:w-[56px] relative z-10 hidden w-[var(--kenar-w,270px)] shrink-0 border-r masaustu:flex"
        >
          <div className="collapsed:w-[55px] flex h-full w-[calc(var(--kenar-w,270px)-1px)] shrink-0 flex-col">
            <div className="collapsed:px-2.5 flex h-9 shrink-0 items-center gap-2 pr-2 pl-3">
              <Link href="/" className="collapsed:hidden flex min-w-0 items-center pl-2">
                <span className="truncate font-serif text-[20px] leading-7 font-medium">
                  {texts.appName}
                </span>
              </Link>
              {/* Boş kalan yer: çerçevesiz Electron penceresinde buradan sürüklenir. */}
              <span className="collapsed:hidden flex-1" aria-hidden />
              <SidebarToggle />
            </div>
            {/* Arkada ne var: nazik ağır iş sırası (Güncelle düğmesiyle aynı dil, üst satırda). */}
            <div className="collapsed:px-2.5 mt-1 shrink-0 px-2">
              <BackgroundSummary />
            </div>

            <nav
              aria-label={t.browsing}
              className="collapsed:items-center collapsed:px-2 relative mt-1 flex flex-col gap-0.5 px-2"
            >
              <NavIndicator
                grup="sayfa"
                sira={PAGE_ORDER.indexOf(current)}
                className="collapsed:inset-x-0 collapsed:mx-auto collapsed:w-8 inset-x-2"
              />
              <NavItem
                href="/"
                active={current === "sohbet"}
                sira={0}
                icon={<MessageCircle className={iconClass} strokeWidth={1.5} aria-hidden />}
                label={t.sohbet}
              />
              <NavItem
                href="/toplanti"
                sira={1}
                active={current === "toplanti"}
                icon={<UsersRound className={iconClass} strokeWidth={1.5} aria-hidden />}
                label={t.toplanti}
                extra={
                  <MeetingBadge
                    baslangic={waiting}
                    className="collapsed:absolute collapsed:-top-0.5 collapsed:-right-0.5 collapsed:h-4 collapsed:min-w-4 collapsed:px-1 collapsed:text-[11px] inline-flex h-5 min-w-5 items-center justify-center rounded-full px-2 text-[11px] font-semibold"
                  />
                }
              />
              <NavItem
                href="/yapilacaklar"
                sira={2}
                active={current === "yapilacaklar"}
                icon={<SquareKanban className={iconClass} strokeWidth={1.5} aria-hidden />}
                label={t.yapilacaklar}
              />
              <NavItem
                href="/dosyalar"
                sira={3}
                active={current === "dosyalar"}
                icon={<FolderOpen className={iconClass} strokeWidth={1.5} aria-hidden />}
                label={t.dosyalar}
                extra={current === "dosyalar" ? undefined : <NewDeliveriesDot />}
              />
              <NavItem
                href="/beyin"
                sira={4}
                active={current === "beyin"}
                icon={<Brain className={iconClass} strokeWidth={1.5} aria-hidden />}
                label={t.beyin}
              />
              {/* Dış uygulama: sayfa değil, ayrı grup (seçim zemini buraya gelmez). Yalnız bu
                  bilgisayarda kısayolu varsa görünür; yeni kurulumda grup hiç yok. */}
              {externalApps.length > 0 && (
                <>
                  <div
                    className="collapsed:mx-auto collapsed:w-6 bg-border-soft mx-2.5 my-1.5 h-px"
                    aria-hidden
                  />
                  {externalApps.map((app) => {
                    const Icon = app.icon === "clapperboard" ? Clapperboard : AppWindow;
                    return (
                      <ExternalAppButton
                        key={app.name}
                        ad={app.name}
                        label={select(app.label.tr, app.label.en)}
                        title={select(app.title.tr, app.title.en)}
                        missingMessage={select(app.missing.tr, app.missing.en)}
                        icon={<Icon className={iconClass} strokeWidth={1.5} aria-hidden />}
                      />
                    );
                  })}
                </>
              )}
            </nav>

            <div className="collapsed:hidden mt-4 flex min-h-0 flex-1 flex-col px-2">
              <div className="mb-0.5 flex h-7 items-center justify-between pr-0.5 pl-2">
                <span className="text-muted-foreground text-[12px]">{t.projeler}</span>
                <NewProjectButton />
              </div>
              <ProjectList
                projects={projects}
                activeSlug={activeSlug}
                showProjects={showProjects}
                base={base}
              />
            </div>
            <div className="collapsed:block collapsed:flex-1 hidden" />

            <div className="collapsed:px-2.5 flex shrink-0 flex-col gap-2 px-2 py-2">
              <UpdateButton />
              <div className="collapsed:flex-col-reverse flex items-center gap-1">
                <div className="collapsed:flex collapsed:w-full collapsed:justify-center min-w-0 flex-1">
                  <ProfileMenu coordinatorDown={coordinatorDown} />
                </div>
                <ThemeButton />
              </div>
            </div>
          </div>
          {/* Menü genişliği (panel-ayirici): kenar çizgisinin üstünde; daraltılmışken yok. */}
          <PanelDivider hedef="kenar" className="collapsed:hidden right-0 translate-x-1/2" />
        </aside>

        <div
          data-kenar-kolon
          className="flex min-h-0 min-w-0 flex-1 flex-col yatay:pb-[env(safe-area-inset-bottom)]"
        >
          <header className="bg-background hidden shrink-0 items-center gap-2 pt-[env(safe-area-inset-top)] pr-1.5 pl-4 mobil:flex [@media(max-height:540px)]:hidden">
            {back ? (
              <Link
                href={back.href}
                data-kontrol
                className="text-foreground -ml-3 flex h-11 min-w-11 items-center gap-0.5 pr-2 text-[17px]"
              >
                <ChevronLeft className="size-6 shrink-0" strokeWidth={2} aria-hidden />
                <span className="truncate">{back.label}</span>
              </Link>
            ) : (
              <span className="flex h-11 shrink-0 items-center text-[20px] font-semibold tracking-[-0.015em]">
                {mobileTitle}
              </span>
            )}
            {/* başlık kesilmez; yer darsa sağdaki haplar kısalır */}
            <div className="ml-auto flex min-w-0 items-center justify-end gap-0.5">
              <ShutdownButton compact className="min-w-0" />
              <BackgroundSummary compact />
              <UpdateButton compact />
              <ThemeButton compact />
              <ProfileMenu coordinatorDown={coordinatorDown} compact />
            </div>
          </header>
          <MobileLanes />
          {showProjects && !noMobileProjectStrip && projects.length > 0 ? (
            <MobileProjects projects={projects} activeSlug={activeSlug} href={projectHref} />
          ) : null}
          {/* Sayfa değişince yalnız içerik yeniden kurulur ve hafifçe yükselerek belirir; kabuk yerinde kalır. */}
          <main
            key={path}
            className={cn(
              "animate-sayfa flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain",
              back ? "mobil:animate-it" : "mobil:animate-sekme",
            )}
          >
            {children}
          </main>
        </div>
        <MobileTabs current={current} waiting={waiting} />
      </div>
    </ChatProjectSetting.Provider>
  );
}
