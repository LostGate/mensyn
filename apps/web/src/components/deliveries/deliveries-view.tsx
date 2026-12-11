"use client";

// Teslimler: Finder Quick Look ile Drive arası. Üstte arama, proje ve tür filtreleri, sıralama ve
// ızgara/liste geçişi; dosyalar tarih gruplarında (Bugün, Dün, Bu hafta…). Seçilen dosya sağdaki
// yeniden boyutlanabilir panelde ya da tam ekranda önizlenir. Klavye: oklar gezinir, boşluk hızlı
// önizlemeyi açar/kapatır, Enter tam ekran, Esc kapatır. Komşu dosyalar önceden yüklenir.
// Liste 5 sn'de bir yoklanır (sekme görünürken). Telefonda önizleme tam ekran açılır.
// Silme: üzerine gelince çöp kutusu; onay kutusu / Shift-Ctrl+tık ile çoklu seçim. Dosyalar
// Geri Dönüşüm Kutusu'na gider ve listeden hemen kalkar; hata olursa geri gelir.
import {
  Archive,
  Check,
  ChevronLeft,
  Copy,
  Download,
  ExternalLink,
  Folder,
  FolderOpen,
  LayoutGrid,
  List,
  Maximize2,
  Minimize2,
  Pin,
  Search,
  Share,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Delivery } from "@/lib/deliveries";
import { clockTime, dateTime } from "@/lib/format";
import { deliveryText as t } from "@/lib/strings";
import { fileType, dayKey, type FileType } from "@/lib/panel-data";
import {
  filter,
  browse,
  changeSelection,
  selectAfterDelete,
  sort,
  dateGroups,
  type Sorting,
  type DateGroup,
} from "@/lib/delivery-view";
import { cn } from "@/lib/utils";
import { size } from "../file-list";
import { accentClass } from "../status";
import { Button } from "../ui/button";
import { scrollWatcher } from "./scrolling";
import { Thumbnail } from "./thumbnail";
import { deliveryExtraText } from "@/lib/strings-extra";
import { local } from "@/lib/language";
import { FileState, FolderCard, FolderLine, archiveText as a } from "./folder-card";
import { VirtualList, type VirtualListCheck } from "./virtual-list-view";
import { overflowMask, useVisibleHeight, useHorizontalScroll, useHeight } from "./sticky";
import { type Item, archiveDaysLeft, edit } from "./delivery-layout";
import { Previewer, fileUrl, onLoad } from "./previewers";
import { writeDeliveryList } from "./delivery-store";
import { typeIcon } from "./type-icon";
import { readSeen, writeSeen, type DeliveryListResponse } from "./seen";

const POLL_MS = 5_000;
/** Arşivdeki dosya: özgün proje/yol + arşive taşındığı zaman. */
type VisibleFile = Delivery & { inArchive?: boolean; archivedAt?: string };
const PANEL_DEFAULT = 560;
const PANEL_MIN = 380;
const WIDTH_KEY = "workspace.teslimler.panel";
const VIEW_KEY = "workspace.teslimler.gorunum";

const keyOf = (f: Delivery) => `${f.project}:${f.path}`;

// Ziyaret başındaki "son görülme" bir kez okunur ve sayfa açık kaldıkça sabit kalır.
let captured: string | undefined;
const seenSnapshot = () => (captured ??= readSeen() ?? "");
const noSubscribe = () => () => {};
const localSnapshot = () => ["localhost", "127.0.0.1"].includes(window.location.hostname);
const shareableSnapshot = () => typeof navigator.canShare === "function";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // depolama kapalıysa tercih yalnızca bu oturumda geçerli
  }
}

/** Dosyayı Web Share ile paylaşır (iOS'ta "Dosyalara Kaydet"); desteklenmiyorsa false. */
async function shareFile(file: Delivery): Promise<boolean> {
  try {
    const blob = await (await fetch(fileUrl(file, true))).blob();
    const f = new File([blob], file.name, { type: blob.type || "application/octet-stream" });
    if (!navigator.canShare?.({ files: [f] })) return false;
    await navigator.share({ files: [f], title: file.name });
    return true;
  } catch (e) {
    return (e as Error).name === "AbortError";
  }
}

/** URL'deki ?proje= ve ?dosya= değerlerini sunucuya gitmeden günceller. */
function syncUrl(project: string | null, selected: string | null) {
  const url = new URL(window.location.href);
  if (project) url.searchParams.set("proje", project);
  else url.searchParams.delete("proje");
  if (selected) url.searchParams.set("dosya", selected);
  else url.searchParams.delete("dosya");
  if (url.href !== window.location.href) {
    window.history.replaceState(window.history.state, "", url);
  }
}

function shortTime(iso: string, now: number): string {
  return dayKey(iso) === dayKey(now)
    ? clockTime(iso)
    : new Intl.DateTimeFormat(local(), { day: "numeric", month: "short" }).format(new Date(iso));
}

const actionClass =
  "text-muted-foreground hover:text-foreground hover:bg-muted inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs transition-colors [&>svg]:size-3.5";

function Actions({
  file,
  dir,
  compact = false,
  onDelete,
}: {
  file: Delivery;
  dir: string | undefined;
  compact?: boolean;
  onDelete?: () => void;
}) {
  const local = useSyncExternalStore(noSubscribe, localSnapshot, () => true);
  const shareable = useSyncExternalStore(noSubscribe, shareableSnapshot, () => false);
  const [notification, setNotification] = useState<string | null>(null);
  const show = (m: string) => {
    setNotification(m);
    window.setTimeout(() => setNotification(null), 1800);
  };
  const inFolder = async () => {
    try {
      const res = await fetch("/api/deliveries/open", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ project: file.project, path: file.path }),
      });
      if (!res.ok) show(t.openFailed);
    } catch {
      show(t.openFailed);
    }
  };
  const copyPath = async () => {
    const path = dir ? `${dir}\\${file.path.replace(/\//g, "\\")}` : file.path;
    try {
      await navigator.clipboard.writeText(path);
      show(t.copied);
    } catch {
      show(t.copyFailed);
    }
  };
  return (
    <div className="relative flex items-center gap-0.5">
      <a href={fileUrl(file)} target="_blank" rel="noopener" title={t.ac} className={actionClass}>
        <ExternalLink aria-hidden />
        {!compact && t.ac}
      </a>
      {local && (
        <button type="button" onClick={inFolder} title={t.openInFolder} className={actionClass}>
          <FolderOpen aria-hidden />
          {!compact && t.openInFolder}
        </button>
      )}
      <button type="button" onClick={copyPath} title={t.copyPath} className={actionClass}>
        <Copy aria-hidden />
        {!compact && t.copyPath}
      </button>
      {shareable ? (
        <button
          type="button"
          title={t.share}
          onClick={() => void shareFile(file).then((ok) => !ok && show(t.shareFailed))}
          className={actionClass}
        >
          <Share aria-hidden />
          {!compact && t.share}
        </button>
      ) : (
        <a href={fileUrl(file, true)} download={file.name} title={t.indir} className={actionClass}>
          <Download aria-hidden />
          {!compact && t.indir}
        </a>
      )}
      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          title={t.del}
          className={cn(actionClass, "hover:text-status-error hover:bg-status-error/10")}
        >
          <Trash2 aria-hidden />
          {!compact && t.del}
        </button>
      )}
      {notification && (
        <span className="bg-foreground text-background animate-in fade-in absolute top-full right-0 z-20 mt-1.5 inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs whitespace-nowrap">
          <Check className="size-3" aria-hidden />
          {notification}
        </span>
      )}
    </div>
  );
}

function PreviewTitle({
  file,
  dir,
  tam: full,
  onFull,
  onClose,
  sira: order,
  onDelete,
  inArchive = false,
}: {
  file: Delivery;
  dir: string | undefined;
  inArchive?: boolean;
  tam: boolean;
  onFull: () => void;
  onClose: () => void;
  sira: string;
  onDelete: () => void;
}) {
  const { label } = typeIcon(file.name);
  return (
    <header className="flex shrink-0 items-center gap-2 border-b py-2 pr-2 pl-4">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium" title={file.path}>
          {file.name}
        </span>
        <span className="text-subtle-foreground flex items-center gap-1.5 truncate text-xs">
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              accentClass(file.accentColor ?? "blue"),
            )}
            aria-hidden
          />
          <span className="truncate">
            {file.projectName} · {label} · {size(file.size)} · {dateTime(file.modifiedAt)}
          </span>
          <span className="shrink-0 tabular-nums">· {order}</span>
        </span>
      </span>
      <span className="mobil:hidden">
        <Actions
          file={file}
          dir={inArchive ? undefined : dir}
          compact={!full}
          {...(inArchive ? {} : { onDelete })}
        />
      </span>
      <span className="bg-border mx-0.5 h-5 w-px mobil:hidden" aria-hidden />
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={onFull}
        title={full ? t.backToPanel : t.fullScreen}
        aria-label={full ? t.backToPanel : t.fullScreen}
        className="mobil:hidden"
      >
        {full ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
      </Button>
      <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t.kapat} title={t.kapat}>
        <X aria-hidden />
      </Button>
    </header>
  );
}

interface ItemProps {
  file: VisibleFile;
  /** Aynı içerikli başka dosya sayısı; saklı: "Sakla" işaretli. */
  copy?: number;
  stored?: boolean;
  selected: boolean;
  yeni: boolean;
  /** Çoklu seçimde işaretli mi; secimModu: en az bir dosya işaretli (kutular hep görünür). */
  isaretli: boolean;
  selectionMode: boolean;
  /** Kısa zaman: bugünse saat, değilse gün ve ay. */
  zaman: string;
  onClick: (e: React.MouseEvent) => void;
  onOpen: () => void;
  onMark: (e: React.MouseEvent) => void;
  onDelete: () => void;
}

/** Yuvarlak köşeli onay kutusu; üzerine gelince ya da seçim modunda görünür. */
function Checkbox({
  file,
  isaretli: marked,
  selectionMode,
  onMark,
  className,
}: Pick<ItemProps, "file" | "isaretli" | "selectionMode" | "onMark"> & { className?: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={marked}
      aria-label={`${t.mark}: ${file.name}`}
      title={t.mark}
      onClick={onMark}
      className={cn(
        "flex size-[18px] items-center justify-center rounded-[5px] border transition-[opacity,background-color,border-color] duration-(--sure-hizli) focus-visible:opacity-100",
        marked
          ? "bg-foreground border-foreground text-background"
          : "bg-card/95 border-border-strong hover:border-foreground",
        marked || selectionMode ? "opacity-100" : "opacity-0 group-hover:opacity-100",
        className,
      )}
    >
      {marked && <Check className="size-3" strokeWidth={3} aria-hidden />}
    </button>
  );
}

function DeleteButton({ onDelete, className }: { onDelete: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onDelete}
      title={t.del}
      aria-label={t.del}
      className={cn(
        "text-muted-foreground hover:text-status-error hover:bg-status-error/10 flex size-7 items-center justify-center rounded-md opacity-0 transition-[opacity,color,background-color] duration-(--sure-hizli) group-hover:opacity-100 focus-visible:opacity-100 mobil:hidden",
        className,
      )}
    >
      <Trash2 className="size-3.5" aria-hidden />
    </button>
  );
}

function Card({
  file,
  copy = 0,
  stored = false,
  selected,
  yeni: newValue,
  isaretli: marked,
  selectionMode,
  zaman: time,
  onClick,
  onOpen,
  onMark,
  onDelete,
}: ItemProps) {
  return (
    <div className="group relative">
      <button
        type="button"
        data-dosya={keyOf(file)}
        onClick={onClick}
        onDoubleClick={onOpen}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "focus-visible:ring-ring/50 flex w-full flex-col gap-2 rounded-xl p-2 text-left transition-[background-color,scale] duration-(--sure-hizli) ease-out outline-none focus-visible:ring-2 active:scale-[0.99]",
          marked || selected ? "bg-muted" : "hover:bg-muted/50",
        )}
      >
        <div
          className={cn(
            "bg-card relative aspect-[4/3] w-full overflow-hidden rounded-lg border transition-[border-color,box-shadow] duration-(--sure-hizli)",
            marked
              ? "border-foreground/60 ring-foreground/15 ring-2"
              : selected
                ? "border-ring ring-ring/25 ring-2"
                : "group-hover:border-border-strong",
          )}
        >
          <Thumbnail file={file} />
        </div>
        {/* w-full: düğme içinde ad satırı kart genişliğini aşmasın; uzun ad üç noktayla kısalır. */}
        <span className="flex w-full min-w-0 flex-col px-1">
          <span className="flex min-w-0 items-center gap-1.5">
            {newValue && (
              <span
                className="bg-brand size-1.5 shrink-0 rounded-full"
                title={t.yeni}
                aria-label={t.yeni}
              />
            )}
            <span className="truncate text-[13px] leading-5 font-medium" title={file.path}>
              {file.name}
            </span>
            {stored && (
              <Pin className="text-subtle-foreground size-3 shrink-0" aria-label={a.hiding} />
            )}
            {copy > 0 && (
              <span
                className="text-subtle-foreground bg-muted shrink-0 rounded px-1 text-[10px] leading-4 font-medium tabular-nums"
                title={a.copy(copy)}
              >
                ×{copy + 1}
              </span>
            )}
          </span>
          <span className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs leading-4">
            <span
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                accentClass(file.accentColor ?? "blue"),
              )}
              aria-hidden
            />
            <span className="truncate">{file.projectName}</span>
            <span className="ml-auto inline-flex shrink-0 items-center gap-1 tabular-nums">
              {file.inArchive && <Archive className="size-3" aria-label={a.inArchive} />}
              {time}
            </span>
          </span>
        </span>
      </button>
      {!file.inArchive && (
        <Checkbox
          file={file}
          isaretli={marked}
          selectionMode={selectionMode}
          onMark={onMark}
          className="absolute top-4 left-4 shadow-sm"
        />
      )}
      {!selectionMode && !file.inArchive && (
        <DeleteButton
          onDelete={onDelete}
          className="bg-card/95 absolute top-4 right-4 border shadow-sm"
        />
      )}
    </div>
  );
}

function Line({
  file,
  copy = 0,
  stored = false,
  selected,
  yeni: newValue,
  isaretli: marked,
  selectionMode,
  onClick,
  onOpen,
  onMark,
  onDelete,
}: ItemProps) {
  const { Icon, label, color } = typeIcon(file.name);
  const boxVisible = marked || selectionMode;
  return (
    <div className="group relative border-t first:border-t-0">
      <button
        type="button"
        data-dosya={keyOf(file)}
        onClick={onClick}
        onDoubleClick={onOpen}
        aria-current={selected ? "true" : undefined}
        className={cn(
          "grid w-full grid-cols-[minmax(0,1fr)_150px_80px_80px_110px_28px] items-center gap-3 px-4 py-2 text-left text-[13px] transition-colors mobil:grid-cols-[minmax(0,1fr)_auto]",
          marked ? "bg-muted" : selected ? "bg-sidebar-active" : "group-hover:bg-muted/50",
        )}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Icon
            className={cn(
              "size-4 shrink-0 transition-opacity",
              color,
              boxVisible ? "opacity-0" : "group-hover:opacity-0",
            )}
            aria-hidden
          />
          <span className="truncate" title={file.path}>
            {file.name}
          </span>
          {newValue && (
            <span className="bg-brand-strong/12 text-(--brand-yazi) shrink-0 rounded-full px-1.5 py-px text-[11px] font-semibold">
              {t.yeni}
            </span>
          )}
          {stored && (
            <Pin className="text-subtle-foreground size-3 shrink-0" aria-label={a.hiding} />
          )}
          {copy > 0 && (
            <span className="text-subtle-foreground bg-muted shrink-0 rounded px-1 text-[10px] leading-4 font-medium tabular-nums">
              ×{copy + 1}
            </span>
          )}
          {file.inArchive && (
            <Archive className="text-subtle-foreground size-3 shrink-0" aria-label={a.inArchive} />
          )}
        </span>
        <span className="text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs mobil:hidden">
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              accentClass(file.accentColor ?? "blue"),
            )}
            aria-hidden
          />
          <span className="truncate">{file.projectName}</span>
        </span>
        <span className="text-subtle-foreground text-xs mobil:hidden">{label}</span>
        <span className="text-subtle-foreground text-right text-xs tabular-nums mobil:hidden">
          {size(file.size)}
        </span>
        <span className="text-subtle-foreground text-right text-xs tabular-nums">
          {dateTime(file.modifiedAt)}
        </span>
        <span className="mobil:hidden" aria-hidden />
      </button>
      {!file.inArchive && (
        <Checkbox
          file={file}
          isaretli={marked}
          selectionMode={selectionMode}
          onMark={onMark}
          className="absolute top-1/2 left-[15px] -translate-y-1/2"
        />
      )}
      {!selectionMode && !file.inArchive && (
        <DeleteButton onDelete={onDelete} className="absolute top-1/2 right-4 -translate-y-1/2" />
      )}
    </div>
  );
}

const TYPE_ORDER: FileType[] = ["gorsel", "pdf", "belge", "tablo", "model", "diger"];
const ARROW_KEYS = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"] as const;
type ArrowKey = (typeof ARROW_KEYS)[number];

export function DeliveriesView({
  initial,
  initialSelected,
  initialProject,
  className,
  dirs = {},
}: {
  initial: DeliveryListResponse;
  initialSelected: string | null;
  initialProject: string | null;
  /** Kök kapsayıcı (panel ızgarasında yükseklik ve boşluk). */
  className?: string;
  /** Proje anahtarı → teslim klasörünün mutlak yolu ("Yolu kopyala" için). */
  dirs?: Record<string, string>;
}) {
  const [data, setData] = useState(initial);
  const [query, setQuery] = useState("");
  const [project, setProject] = useState<string | null>(initialProject);
  const [type, setType] = useState<FileType | null>(null);
  const [sorting, setSorting] = useState<Sorting>("yeni");
  const [view, setView] = useState<"izgara" | "liste">("izgara");
  const [selected, setSelected] = useState<string | null>(initialSelected);
  // Arşiv: "Güncel" teslimler ya da arşivdekiler; arama her zaman arşivi de kapsar.
  const [field, setField] = useState<"guncel" | "arsiv">("guncel");
  const [archive, setArchive] = useState<VisibleFile[] | null>(null);
  const [stored, setStored] = useState<Set<string>>(() => new Set());
  // Açık klasör: yalnız o klasörün dosyaları listelenir.
  const [folder, setFolder] = useState<{ project: string; klasor: string; ad: string } | null>(
    null,
  );
  const [mode, setMode] = useState<"kapali" | "panel" | "tam">(
    initialSelected ? "panel" : "kapali",
  );
  const [width, setWidth] = useState(PANEL_DEFAULT);
  const listRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Sayfa kaydırılınca filtre şeridi üstte yapışık kalır; tarih başlığı ve panel ona göre durur.
  const filterRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const filterH = useHeight(filterRef);
  // Çoklu seçim (işaretli dosyalar) ve Shift aralığının çapası.
  const [marked, setMarked] = useState<Set<string>>(() => new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  // Silinmesi istenen ama sunucu listesinden henüz düşmemiş dosyalar (listede gizli).
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [deletable, setToDelete] = useState<Delivery[] | null>(null);
  const [notification, setNotification] = useState<{ metin: string; hata: boolean } | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const notificationTime = useRef<number | undefined>(undefined);
  const notify = useCallback((text: string, error = false) => {
    window.clearTimeout(notificationTime.current);
    setNotification({ metin: text, hata: error });
    notificationTime.current = window.setTimeout(() => setNotification(null), error ? 4000 : 2400);
  }, []);

  // Tarayıcıda hatırlanan tercihler (görünüm, panel genişliği) ilk çizimden sonra okunur.
  useEffect(() => {
    const id = window.setTimeout(() => {
      if (read(VIEW_KEY) === "liste") setView("liste");
      const w = Number(read(WIDTH_KEY));
      if (w >= PANEL_MIN) setWidth(w);
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const seenBefore = useSyncExternalStore(noSubscribe, seenSnapshot, () => null);
  useEffect(() => () => (captured = undefined), []);
  const newest = data.files[0]?.modifiedAt;
  useEffect(() => {
    if (newest) writeSeen(newest);
  }, [newest]);
  useEffect(() => syncUrl(project, mode === "kapali" ? null : selected), [project, selected, mode]);

  const load = useCallback(async () => {
    if (document.hidden) return;
    try {
      const res = await fetch("/api/deliveries", { cache: "no-store" });
      if (!res.ok) return;
      const newValue = (await res.json()) as DeliveryListResponse;
      setData(newValue);
      // Sunucu listesinden düşenler artık gizlenmek zorunda değil.
      setHidden((g) => {
        if (g.size === 0) return g;
        const remaining = new Set(newValue.files.map(keyOf).filter((k) => g.has(k)));
        return remaining.size === g.size ? g : remaining;
      });
    } catch {
      // Bir sonraki yoklamada denenir.
    }
  }, []);
  const loadArchive = useCallback(async () => {
    try {
      const [ar, sk] = await Promise.all([
        fetch("/api/deliveries/archive", { cache: "no-store" }),
        fetch("/api/deliveries/keep", { cache: "no-store" }),
      ]);
      if (ar.ok) {
        const { files: list } = (await ar.json()) as { files: VisibleFile[] };
        setArchive(list.map((f) => ({ ...f, inArchive: true })));
      }
      if (sk.ok) setStored(new Set(((await sk.json()) as { keys: string[] }).keys));
    } catch {
      // bir sonraki açılışta yeniden denenir
    }
  }, []);
  useEffect(() => {
    // Arşiv sayısı (düğmede) ve Sakla işaretleri sunucudan; ilk çizimden hemen sonra.
    const id = window.setTimeout(() => void loadArchive(), 0);
    return () => window.clearTimeout(id);
  }, [loadArchive]);
  useEffect(() => {
    const timer = window.setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [load]);

  const visible = useMemo(
    () => (hidden.size ? data.files.filter((f) => !hidden.has(keyOf(f))) : data.files),
    [data.files, hidden],
  );
  // Başlıktaki takvim aynı listeyi izler (silinenler hemen düşer).
  useEffect(() => writeDeliveryList(visible), [visible]);
  useEffect(() => () => writeDeliveryList(null), []);
  const files: VisibleFile[] = useMemo(() => {
    const source = field === "arsiv" ? (archive ?? []) : visible;
    const list = sort(filter(source, { sorgu: query, proje: project, tur: type }), sorting);
    return folder
      ? list.filter((f) => f.project === folder.project && f.path.startsWith(`${folder.klasor}/`))
      : list;
  }, [field, archive, visible, query, project, type, sorting, folder]);
  // Güncel görünümde arama arşivi de tarar; eşleşenler en altta "Arşivde" grubunda.
  const archiveMatching = useMemo(
    () =>
      field === "guncel" && query.trim() && archive && !folder
        ? sort(filter(archive, { sorgu: query, proje: project, tur: type }), sorting)
        : [],
    [field, archive, query, project, type, sorting, folder],
  );
  // Tarih grupları için "şimdi": ilk çizimde en yeni dosyanın zamanı, sonra gerçek saat.
  const [now, setNow] = useState(() => Date.parse(initial.files[0]?.modifiedAt ?? "") || 0);
  useEffect(() => {
    const id = window.setTimeout(() => setNow(Date.now()), 0);
    return () => window.clearTimeout(id);
  }, [data.files]);
  const groups = useMemo(() => {
    // Aramada ve açık klasörde klasörler açık listelenir; kopyalar her zaman tek öğede.
    const items = edit(files, { withFolder: !query.trim() && !folder });
    const g: { grup: string | null; files: Item<VisibleFile>[] }[] =
      sorting === "yeni" || sorting === "eski"
        ? dateGroups(items, now)
        : [{ grup: null, files: items }];
    if (archiveMatching.length)
      g.push({ grup: "arsiv", files: edit(archiveMatching, { withFolder: false }) });
    return g;
  }, [files, archiveMatching, query, folder, sorting, now]);
  const allItems = useMemo(() => groups.flatMap((g) => g.files), [groups]);
  const navigation = useMemo(() => allItems.map((o) => o.anahtar), [allItems]);
  const fileOrder = useMemo(
    () => allItems.filter((o) => o.tur === "dosya").map((o) => o.anahtar),
    [allItems],
  );

  const index = selected ? navigation.indexOf(selected) : -1;
  const selectedItem = index >= 0 ? allItems[index]! : null;
  const current = selectedItem?.tur === "dosya" ? selectedItem.file : null;
  const openFolder = (o: Extract<Item<VisibleFile>, { tur: "klasor" }>) => {
    setFolder({ project: o.project, klasor: o.klasor, ad: o.projectName });
    setSelected(null);
    setMode("kapali");
  };
  const selectionMode = marked.size > 0;
  const markedFiles = useMemo(() => files.filter((f) => marked.has(keyOf(f))), [files, marked]);

  // Silme: listeden hemen kalkar; sunucu reddederse geri gelir.
  const del = async (list: Delivery[]) => {
    setToDelete(null);
    const keys = new Set(list.map(keyOf));
    const next = selectAfterDelete(navigation, selected, keys);
    if (next !== selected) {
      setSelected(next);
      if (!next) setMode("kapali");
    }
    setHidden((g) => new Set([...g, ...keys]));
    setMarked((s) => new Set([...s].filter((k) => !keys.has(k))));
    let ok = false;
    try {
      const res = await fetch("/api/deliveries/delete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ items: list.map((f) => ({ project: f.project, path: f.path })) }),
      });
      ok = res.ok;
    } catch {
      ok = false;
    }
    if (ok) {
      notify(t.deleted(list.length));
      void load();
    } else {
      setHidden((g) => new Set([...g].filter((k) => !keys.has(k))));
      notify(t.deleteFailed, true);
    }
  };

  // Onay penceresi: açılınca odak "Sil" düğmesinde (Enter onaylar, Esc vazgeçer).
  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (deletable && !d.open) d.showModal();
    if (!deletable && d.open) d.close();
  }, [deletable]);
  const isNew = (f: Delivery) =>
    seenBefore !== null && seenBefore !== "" && f.modifiedAt > seenBefore;

  // Komşular önceden yüklenir; seçili öğe yalnız seçim değişince görünür alana kaydırılır
  // (yoklama `files`'ı her 5 sn'de yeniler; o zaman kaydırmak kullanıcıyı yukarı atıyordu).
  const [shouldScroll] = useState(scrollWatcher);
  const virtualRef = useRef<VirtualListCheck | null>(null);
  useEffect(() => {
    if (index < 0) return;
    for (const d of [1, -1, 2]) {
      const o = allItems[index + d];
      if (o?.tur === "dosya") onLoad(o.file);
    }
    if (!shouldScroll(selected)) return;
    // Liste sanallaştırıldı: seçili kart DOM'da olmayabilir; satırı sanal liste kaydırır.
    virtualRef.current?.scroll(index);
  }, [index, allItems, selected, shouldScroll]);

  useEffect(() => {
    const columnCount = () => {
      const el = listRef.current?.querySelector<HTMLElement>("[data-izgara]");
      if (!el || view === "liste") return 1;
      return getComputedStyle(el).gridTemplateColumns.split(" ").length;
    };
    const key = (e: KeyboardEvent) => {
      if (deletable) return;
      const typing =
        e.target instanceof Element &&
        e.target.closest("input, textarea, select, [contenteditable]");
      if (e.key === "Delete" && !typing) {
        if (field === "arsiv" || current?.inArchive) return;
        const list = markedFiles.length
          ? markedFiles
          : current
            ? [current]
            : selectedItem?.tur === "klasor"
              ? selectedItem.files
              : [];
        if (list.length) {
          e.preventDefault();
          setToDelete(list);
        }
        return;
      }
      if (e.key === "Escape") {
        if (!typing && mode === "kapali" && marked.size) {
          e.preventDefault();
          setMarked(new Set());
          return;
        }
        if (!typing && mode === "kapali" && folder) {
          e.preventDefault();
          setFolder(null);
          return;
        }
        if (typing || mode === "kapali") return;
        e.preventDefault();
        setMode(mode === "tam" ? "panel" : "kapali");
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if ((ARROW_KEYS as readonly string[]).includes(e.key)) {
        e.preventDefault();
        const newValue = browse(index, navigation.length, e.key as ArrowKey, columnCount());
        if (newValue >= 0) {
          setSelected(navigation[newValue]!);
          // Klasörün önizlemesi yok: klasör seçilince açık panel kapanır.
          if (allItems[newValue]?.tur === "klasor") setMode("kapali");
        }
      } else if ((e.key === " " || e.key === "Enter") && selectedItem?.tur === "klasor") {
        e.preventDefault();
        openFolder(selectedItem);
      } else if (e.key === " ") {
        e.preventDefault();
        if (!current) {
          const first = allItems[0];
          if (first?.tur === "dosya") {
            setSelected(first.anahtar);
            setMode("panel");
          } else if (first) setSelected(first.anahtar);
        } else setMode(mode === "kapali" ? "panel" : "kapali");
      } else if (e.key === "Enter" && current) {
        e.preventDefault();
        setMode(mode === "tam" ? "panel" : "tam");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [
    index,
    navigation,
    allItems,
    selectedItem,
    current,
    mode,
    view,
    deletable,
    marked,
    markedFiles,
    field,
    folder,
  ]);

  const select = (f: Delivery) => {
    setSelected(keyOf(f));
    setMode((m) => (m === "kapali" ? "panel" : m));
  };
  const openUp = (f: Delivery) => {
    setSelected(keyOf(f));
    setMode("tam");
  };
  // Onay kutusu ya da Shift/Ctrl+tık (veya seçim modunda tık) işaretler; düz tık önizler.
  // Shift ile ilk seçimde çapa, önizlenen dosyadır.
  const mark = (f: Delivery, interval: boolean) => {
    const k = keyOf(f);
    setMarked((s) => changeSelection(s, fileOrder, anchor ?? selected, k, interval));
    setAnchor(k);
  };
  const click = (f: Delivery, e: React.MouseEvent) => {
    if (e.shiftKey || e.ctrlKey || e.metaKey || selectionMode) {
      e.preventDefault();
      mark(f, e.shiftKey);
      return;
    }
    select(f);
  };
  const attachmentProps = (o: Extract<Item<VisibleFile>, { tur: "dosya" }>) => ({
    copy: o.copies.length,
    stored: stored.has(`${o.file.project}/${o.file.path}`),
  });
  const itemProps = (f: VisibleFile) => ({
    file: f,
    selected: keyOf(f) === selected,
    yeni: isNew(f),
    isaretli: marked.has(keyOf(f)),
    selectionMode,
    zaman: shortTime(f.modifiedAt, now),
    onClick: (e: React.MouseEvent) => click(f, e),
    onOpen: () => openUp(f),
    onMark: (e: React.MouseEvent) => mark(f, e.shiftKey),
    onDelete: () => setToDelete([f]),
  });

  // Panel genişliği: tutamaçla sürüklenir, tarayıcıda hatırlanır.
  const drag = (e: React.PointerEvent) => {
    e.preventDefault();
    const root = rootRef.current?.getBoundingClientRect();
    if (!root) return;
    let last = width;
    const movement = (home: PointerEvent) => {
      last = Math.min(Math.max(root.right - home.clientX, PANEL_MIN), root.width * 0.7);
      setWidth(last);
    };
    const done = () => {
      window.removeEventListener("pointermove", movement);
      window.removeEventListener("pointerup", done);
      write(WIDTH_KEY, String(Math.round(last)));
    };
    window.addEventListener("pointermove", movement);
    window.addEventListener("pointerup", done);
  };

  const projects = data.projects.filter((p) => visible.some((f) => f.project === p.key));
  const typeCount = useMemo(() => {
    const m = new Map<FileType, number>();
    for (const f of visible) {
      if (project && f.project !== project) continue;
      const k = fileType(f.name);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [visible, project]);
  const order = current ? `${index + 1}/${navigation.length}` : "";

  // Arşivden geri getir: dosya eski yerine döner, güncel listede görünür.
  const restore = async (f: VisibleFile) => {
    let ok = false;
    try {
      const res = await fetch("/api/deliveries/archive/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ project: f.project, path: f.path }),
      });
      ok = res.ok;
      if (!ok) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        notify(j?.error ?? a.restoreFailed, true);
      }
    } catch {
      notify(a.restoreFailed, true);
    }
    if (ok) {
      notify(a.geriGetirildi);
      await Promise.all([load(), loadArchive()]);
    }
  };
  // Sakla işareti: hemen yansır, sunucu reddederse geri alınır.
  const toggleKeep = async (f: VisibleFile) => {
    const k = `${f.project}/${f.path}`;
    const newValue = !stored.has(k);
    const apply = (value: boolean) =>
      setStored((s) => {
        const n = new Set(s);
        if (value) n.add(k);
        else n.delete(k);
        return n;
      });
    apply(newValue);
    try {
      const res = await fetch("/api/deliveries/keep", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ project: f.project, path: f.path, keep: newValue }),
      });
      if (!res.ok) apply(!newValue);
    } catch {
      apply(!newValue);
    }
  };
  const status = current && (
    <FileState
      inArchive={!!current.inArchive}
      archivedAt={current.archivedAt}
      stored={stored.has(`${current.project}/${current.path}`)}
      daysLeft={archiveDaysLeft(current.modifiedAt, now)}
      copies={selectedItem?.tur === "dosya" ? selectedItem.copies : []}
      onKeep={() => void toggleKeep(current)}
      onRestore={() => void restore(current)}
    />
  );
  const preview = current && (
    <div
      key={keyOf(current)}
      className="bg-muted/30 animate-in fade-in min-h-0 flex-1 duration-(--sure-hizli)"
    >
      <Previewer
        file={current}
        actions={
          <Actions
            file={current}
            dir={current.inArchive ? undefined : dirs[current.project]}
            {...(current.inArchive ? {} : { onDelete: () => setToDelete([current]) })}
          />
        }
      />
    </div>
  );
  useVisibleHeight(panelRef, rootRef, !!current && mode === "panel");
  const chipsRef = useRef<HTMLDivElement>(null);
  const chipsOverflow = useHorizontalScroll(chipsRef, project);
  const proseckleri = [
    { key: null as string | null, name: t.tumu, accentColor: null as string | null },
    ...projects,
  ];

  return (
    <div ref={rootRef} className={cn("flex flex-1", className)}>
      <div className="flex min-w-0 flex-1 flex-col">
        <div
          ref={filterRef}
          className="bg-panel-bg sticky top-0 z-20 -mx-2 flex shrink-0 flex-wrap items-center gap-2 px-2 pt-3 pb-3 cercevesiz:pr-[calc(var(--pencere-sag)+0.5rem)]"
        >
          <div className="relative w-64 max-w-full mobil:w-full">
            <Search
              className="text-subtle-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.ara}
              aria-label={t.ara}
              className="bg-card placeholder:text-subtle-foreground focus-visible:border-border-strong h-8 w-full rounded-lg border pr-3 pl-8 text-[13px] outline-none mobil:h-11 mobil:text-base"
            />
          </div>
          {/* Şerit ince kalsın diye proje çipleri tek satırda; sığmayınca yatay kayar, kenarı solar. */}
          <div
            ref={chipsRef}
            style={{ maskImage: overflowMask(chipsOverflow.sol, chipsOverflow.sag) }}
            className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0 mobil:-mx-3 mobil:w-[calc(100%+1.5rem)] mobil:flex-none mobil:px-3"
            role="tablist"
            aria-label={t.projeler}
          >
            {proseckleri.map((p) => {
              const active = project === p.key;
              return (
                <button
                  key={p.key ?? "tumu"}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setProject(p.key)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] transition-colors mobil:h-11",
                    active
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted",
                  )}
                >
                  {p.key && (
                    <span
                      className={cn("size-1.5 rounded-full", accentClass(p.accentColor ?? "blue"))}
                      aria-hidden
                    />
                  )}
                  {p.name}
                </button>
              );
            })}
          </div>
          <span className="bg-border mx-1 h-5 w-px mobil:hidden" aria-hidden />
          <select
            value={type ?? ""}
            onChange={(e) => setType((e.target.value || null) as FileType | null)}
            aria-label={t.typeFilter}
            className="bg-card text-muted-foreground h-8 rounded-lg border px-2 text-[13px] outline-none mobil:h-11"
          >
            <option value="">{t.allTypes}</option>
            {TYPE_ORDER.filter((k) => typeCount.get(k)).map((k) => (
              <option key={k} value={k}>
                {t.tur[k]} ({typeCount.get(k)})
              </option>
            ))}
          </select>
          <select
            value={sorting}
            onChange={(e) => setSorting(e.target.value as Sorting)}
            aria-label={t.sort}
            className="bg-card text-muted-foreground h-8 rounded-lg border px-2 text-[13px] outline-none mobil:h-11"
          >
            <option value="yeni">{t.sorting.yeni}</option>
            <option value="eski">{t.sorting.eski}</option>
            <option value="ad">{t.sorting.ad}</option>
            <option value="boyut">{t.sorting.boyut}</option>
          </select>
          <button
            type="button"
            aria-pressed={field === "arsiv"}
            onClick={() => {
              setField(field === "arsiv" ? "guncel" : "arsiv");
              setFolder(null);
              setSelected(null);
              setMode("kapali");
              setMarked(new Set());
              if (field === "guncel") void loadArchive();
            }}
            title={a.archiveDescription}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[13px] transition-colors mobil:ml-0 mobil:h-11 [&>svg]:size-3.5",
              field === "arsiv"
                ? "bg-foreground text-background border-transparent"
                : "bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            <Archive aria-hidden />
            {a.arsiv}
            {archive !== null && (
              <span
                className={cn(
                  "tabular-nums",
                  field === "arsiv" ? "text-background/70" : "text-subtle-foreground",
                )}
              >
                {archive.length}
              </span>
            )}
          </button>
          <div className="bg-muted flex rounded-lg p-0.5">
            {(["izgara", "liste"] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setView(g);
                  write(VIEW_KEY, g);
                }}
                aria-pressed={view === g}
                title={g === "izgara" ? t.grid : t.liste}
                aria-label={g === "izgara" ? t.grid : t.liste}
                className={cn(
                  "flex h-7 w-8 items-center justify-center rounded-md transition-colors [&>svg]:size-3.5",
                  view === g
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {g === "izgara" ? <LayoutGrid aria-hidden /> : <List aria-hidden />}
              </button>
            ))}
          </div>
        </div>

        {selectionMode && (
          <div className="bg-card animate-in fade-in slide-in-from-top-1 mb-3 flex h-10 shrink-0 items-center gap-1 rounded-lg border pr-1 pl-3 text-[13px] duration-(--sure-hizli)">
            <span className="font-medium tabular-nums">{t.selectedCount(marked.size)}</span>
            <span className="bg-border mx-2 h-4 w-px" aria-hidden />
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => setMarked(new Set(files.map(keyOf)))}
            >
              {t.selectAll}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => setMarked(new Set())}
            >
              {t.clearSelection}
            </Button>
            <Button
              variant="danger"
              size="sm"
              className="ml-auto h-8"
              onClick={() => markedFiles.length && setToDelete(markedFiles)}
            >
              <Trash2 className="!size-3.5" aria-hidden />
              {t.deleteSelected}
            </Button>
          </div>
        )}

        {(folder || field === "arsiv") && (
          <div className="mb-3 flex min-h-8 shrink-0 items-center gap-2 text-[13px]">
            {folder ? (
              <>
                <button
                  type="button"
                  onClick={() => setFolder(null)}
                  className="text-muted-foreground hover:text-foreground hover:bg-muted -ml-2 inline-flex h-8 items-center gap-1 rounded-md pr-2 pl-1.5 transition-colors"
                >
                  <ChevronLeft className="size-4" aria-hidden />
                  {field === "arsiv" ? a.arsiv : a.allDeliveries}
                </button>
                <span className="text-subtle-foreground" aria-hidden>
                  /
                </span>
                <span className="text-muted-foreground truncate">{folder.ad}</span>
                <span className="text-subtle-foreground" aria-hidden>
                  /
                </span>
                <span className="inline-flex min-w-0 items-center gap-1.5 font-medium">
                  <Folder className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
                  <span className="truncate">{folder.klasor}</span>
                </span>
                <span className="text-subtle-foreground tabular-nums">{files.length}</span>
              </>
            ) : (
              <span className="text-subtle-foreground py-1 text-xs leading-4">
                {a.archiveDescription}
              </span>
            )}
          </div>
        )}

        <div ref={listRef} className="flex flex-1 flex-col">
          {allItems.length === 0 ? (
            <div className="text-subtle-foreground flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-5 py-16 text-center text-sm">
              {field === "arsiv" ? (
                <Archive className="size-5" aria-hidden />
              ) : (
                <Search className="size-5" aria-hidden />
              )}
              {field === "arsiv" && !query
                ? a.archiveEmpty
                : visible.length === 0
                  ? t.bos
                  : t.noResult}
            </div>
          ) : (
            <VirtualList
              gruplar={groups}
              gorunum={view}
              etiket={(g) => (g === "arsiv" ? a.inArchive : deliveryExtraText.grup[g as DateGroup])}
              anahtar={(o) => o.anahtar}
              kart={(o) =>
                o.tur === "klasor" ? (
                  <FolderCard
                    oge={o}
                    selected={o.anahtar === selected}
                    zaman={shortTime(o.modifiedAt, now)}
                    onOpen={() => openFolder(o)}
                  />
                ) : (
                  <Card {...itemProps(o.file)} {...attachmentProps(o)} />
                )
              }
              satir={(o) =>
                o.tur === "klasor" ? (
                  <FolderLine
                    oge={o}
                    selected={o.anahtar === selected}
                    onOpen={() => openFolder(o)}
                  />
                ) : (
                  <Line {...itemProps(o.file)} {...attachmentProps(o)} />
                )
              }
              check={virtualRef}
              stickyTop={filterH}
              alt={
                <p className="text-subtle-foreground pt-1 text-xs mobil:hidden">{t.kisayollar}</p>
              }
            />
          )}
        </div>
      </div>

      {current && mode === "panel" && (
        <>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t.panelSize}
            onPointerDown={drag}
            className="group sticky top-3 mt-3 flex h-(--panel-h,32rem) w-4 shrink-0 cursor-col-resize items-center justify-center self-start mobil:hidden"
          >
            <span className="bg-border group-hover:bg-ring h-10 w-1 rounded-full transition-colors" />
          </div>
          <aside
            ref={panelRef}
            style={{ width }}
            className="bg-card animate-in fade-in slide-in-from-right-2 sticky top-3 mt-3 flex h-(--panel-h,32rem) min-h-0 shrink-0 flex-col self-start overflow-hidden rounded-xl border duration-(--sure-orta) mobil:fixed mobil:inset-0 mobil:z-50 mobil:mt-0 mobil:!h-auto mobil:!w-full mobil:rounded-none"
          >
            <PreviewTitle
              file={current}
              dir={dirs[current.project]}
              tam={false}
              onFull={() => setMode("tam")}
              onClose={() => setMode("kapali")}
              sira={order}
              onDelete={() => setToDelete([current])}
              inArchive={!!current.inArchive}
            />
            {status}
            {preview}
          </aside>
        </>
      )}

      {current && mode === "tam" && (
        <div
          className="bg-background/95 animate-in fade-in fixed inset-0 z-50 flex flex-col duration-(--sure-orta) cercevesiz:pt-[calc(var(--guvenli-ust)-1rem)]"
          role="dialog"
          aria-modal="true"
          aria-label={current.name}
        >
          <div className="bg-card animate-in zoom-in-95 m-4 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border shadow-lg duration-(--sure-orta) mobil:m-0 mobil:rounded-none">
            <PreviewTitle
              file={current}
              dir={dirs[current.project]}
              tam
              onFull={() => setMode("panel")}
              onClose={() => setMode("kapali")}
              sira={order}
              onDelete={() => setToDelete([current])}
              inArchive={!!current.inArchive}
            />
            {status}
            {preview}
          </div>
        </div>
      )}

      <dialog
        ref={dialogRef}
        onClose={() => setToDelete(null)}
        onClick={(e) => {
          if (e.target === dialogRef.current) setToDelete(null);
        }}
        className="bg-card text-card-foreground shadow-pop m-auto w-[min(380px,calc(100vw-32px))] rounded-2xl border p-0 backdrop:bg-black/40"
      >
        {deletable && (
          <form
            className="flex flex-col gap-1.5 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              void del(deletable);
            }}
          >
            <h2 className="truncate text-[14px] font-semibold">
              {t.deletable(deletable.length, deletable[0]?.name ?? "")}
            </h2>
            <p className="text-muted-foreground text-[13px]">{t.deleteDescription}</p>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setToDelete(null)}>
                {t.giveUp}
              </Button>
              <Button
                type="submit"
                size="sm"
                autoFocus
                className="bg-status-error text-white hover:opacity-85"
              >
                {t.del}
              </Button>
            </div>
          </form>
        )}
      </dialog>

      {notification && (
        <div
          role="status"
          className={cn(
            "animate-in fade-in slide-in-from-bottom-2 fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-lg px-3 py-2 text-[13px] shadow-lg duration-(--sure-hizli)",
            notification.hata ? "bg-status-error text-white" : "bg-foreground text-background",
          )}
        >
          {notification.metin}
        </div>
      )}
    </div>
  );
}
