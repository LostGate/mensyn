// "Arkada ne var" penceresi verisi (2026-12-03): nazik ağır iş sırası (çalışan, sıradaki, slotu bırakan,
// son biten) ve çalışanların arka plan komutları (ekip kaydı) tek listede. Her satır: sade ad, gerçek
// sahip (çalışan adı, kullanıcı ya da "Sistem"), proje, durum ve nedeni, başlama anı, geçmişten tahmin.
// Tahmin yoksa yazılmaz. Saf: sunucu (uç nokta) ve istemci (süre metinleri) birlikte kullanır.
import type {
  PanelBiten,
  PanelBirakan,
  PanelCalisan,
  PanelSiradaki,
  PanelVerisi,
} from "@workspace/nazik/panel.mjs";
import type { RenderIlerlemesi } from "@workspace/nazik/progress.mjs";
import type { OdakDurumu } from "@workspace/nazik/focus.mjs";
import { local } from "./language";
import { backgroundLibText } from "./strings-lib";

export type TaskStatus = "calisiyor" | "duraklatildi" | "sirada" | "birakti" | "sessiz";

export interface TaskOwner {
  tur: "calisan" | "kullanici" | "sistem" | "bilinmiyor";
  /** Görünen ad: "Luna", "Deniz", "Sistem", "Bilinmiyor". */
  ad: string;
  rol?: string;
}

/** Çıktının kaynağı: nazik günlüğü (`<ms>-<pid>.log`) ya da çalışanın arka plan komutu. */
export type OutputSource = { tur: "log"; ad: string } | { tur: "komut"; rol: string; id: string };

export interface BackgroundJob {
  /** Kararlı kimlik: "n:<pid>" (nazik) ya da "k:<rol>:<id>" (arka plan komutu). */
  anahtar: string;
  kaynak: "nazik" | "komut";
  ad: string;
  /** Tam komut (gösterim ve Kopyala). */
  komut: string;
  /** Kısa okunur komut (liste satırının ikinci satırı). */
  kisa: string;
  sahip: TaskOwner;
  proje?: string;
  durum: TaskStatus;
  /** Durumun nedeni: "CPU sıcak (88 °C)", "test için", "3. sırada" … */
  neden?: string;
  /** Başlama anı (ms; sıradaki işte sıraya giriş). */
  basladi?: number;
  tahminMs?: number;
  kosu?: number;
  /** Tahmin yalnız düşen koşulardan. */
  tahminDusen?: boolean;
  /** nazik işinin PID'i (komutta pencere ayrıca arar). */
  pid?: number;
  cikti?: OutputSource;
  ilerleme?: RenderIlerlemesi;
}

export type FinishedResult = "gecti" | "dustu" | "bitti" | "hata";

export interface BackgroundFinished {
  anahtar: string;
  ad: string;
  komut: string;
  kisa: string;
  sahip: TaskOwner;
  proje?: string;
  sureMs: number;
  sonuc: FinishedResult;
  kod: number | null;
  bitti: number;
  cikti?: OutputSource;
}

export interface BackgroundData {
  now: number;
  slot: number;
  isler: BackgroundJob[];
  biten: BackgroundFinished[];
  odak: OdakDurumu;
}

/** Ekip kaydındaki arka plan komutu (TeamArkaKomut) + sahibi. */
export interface RoleCommand {
  rol: string;
  id: string;
  ad?: string;
  komut: string;
  cikti?: string;
  hedefler?: string[];
  zaman: string;
  proje?: string;
}

export interface Namer {
  /** Rol kimliği → görünen ad ("calisan4" → "Luna"). */
  rolAdi: (role: string) => string;
  /** Kullanıcının adı ("Deniz"). */
  kullanici: string;
}

/** Ham komut → kategori adı. Etiketi insan yazmışsa (ör. "günlük tam test") onu büyük harfle verir. */
export function taskName(g: { etiket?: string; cmd?: string; tur?: string }): string {
  const e = String(g.etiket ?? "").trim();
  const k = `${e} ${g.cmd ?? ""}`.toLowerCase();
  if (e && humanLabel(e)) return e.charAt(0).toLocaleUpperCase(local()) + e.slice(1);
  if (g.tur === "render" || /blender|render|cycles|\bcad (?:calistir|run)\b/.test(k))
    return backgroundLibText.image;
  if (/ffmpeg|remotion|video/.test(k)) return backgroundLibText.video;
  if (/playwright|screenshot|ekran|cek\.(c|m)?js|isaretle/.test(k)) return backgroundLibText.screen;
  if (/\btypecheck\b|\btsc\b/.test(k)) return backgroundLibText.tip;
  if (/\blint\b|eslint/.test(k)) return backgroundLibText.lint;
  if (g.tur === "test" || /vitest|jest|pytest|\btest\b/.test(k)) return backgroundLibText.tests;
  if (/\b(build|derle)\b/.test(k)) return backgroundLibText.build;
  if (/\b(npm|pnpm|yarn|pip) (i|install|ci|add)\b/.test(k)) return backgroundLibText.paket;
  if (/\b(dev|serve|start|preview|watch)\b|next dev|vite\b/.test(k))
    return backgroundLibText.server;
  if (/\bsleep\b|until\b|while\b/.test(k)) return backgroundLibText.bekleme;
  return backgroundLibText.komut;
}

const COMMAND_WORD =
  /^(npm|npx|pnpm|yarn|node|python|py|pip|cad|nazik|git|bash|sh|cmd|powershell|pwsh|electron|blender|ffmpeg|tsc|vitest|cargo|go|make|curl|sleep|cd|ls|for|while|\.\/|[a-z]:[\\/])/i;
/** Komut değil insan diliyle yazılmış etiket mi ("günlük tam test" evet, "npm test" hayır). */
function humanLabel(e: string): boolean {
  return !COMMAND_WORD.test(e) && !/[\\/=|&<>]|--/.test(e) && /\s/.test(e);
}

/** Kısa okunur komut: kabuk sarmalayıcısı ve yönlendirme atılır, yollar dosya adına iner, en çok 90 karakter. */
export function shortCommand(cmd: string): string {
  let s = cmd.replace(/\s+/g, " ").trim();
  s = s.replace(/^(?:nazik calistir|throttle run) (?:--[a-z-]+(?: [^-\s]\S*)? )*-- /i, "");
  s = s.replace(/\s+(?:\d?>>?|&>)\s*\S+/g, "").replace(/\s+2>&1/g, "");
  s = s
    .split(" ")
    .map((t) =>
      /[\\/]/.test(t) && !/^https?:/.test(t) ? (t.split(/[\\/]/).filter(Boolean).pop() ?? t) : t,
    )
    .join(" ");
  return s.length > 90 ? `${s.slice(0, 89)}…` : s;
}

/** Sahip: kullanıcı > rol (çalışan adı) > kaynak ("sistem") > bilinmiyor. */
export function ownerOf(g: { sahip?: string; rol?: string; kaynak?: string }, a: Namer): TaskOwner {
  if (g.sahip === "kullanici") return { tur: "kullanici", ad: a.kullanici };
  if (g.rol) return { tur: "calisan", ad: a.rolAdi(g.rol), rol: g.rol };
  if (g.kaynak === "sistem") return { tur: "sistem", ad: backgroundLibText.sistem };
  if (g.kaynak) return { tur: "sistem", ad: g.kaynak };
  return { tur: "bilinmiyor", ad: backgroundLibText.bilinmiyor };
}

/** Duraklatılan işin nedeni (sıcaklık, öne alma, odak). */
export function pauseReason(
  g: Pick<PanelCalisan, "duraklatan" | "sicak" | "tur" | "durum">,
): string | undefined {
  if (g.sicak)
    return g.tur === "test"
      ? backgroundLibText.cpuHotTest(g.sicak)
      : backgroundLibText.cpuHot(g.sicak);
  if (g.durum !== "duraklatildi") return undefined;
  const d = g.duraklatan ?? "";
  if (!d) return undefined;
  if (/odak/i.test(d)) return backgroundLibText.focusOpen;
  return d;
}

type Throttle = Pick<PanelVerisi, "calisan" | "sirada" | "birakilan"> & { biten?: PanelBiten[] };

const throttleBase = (
  g: PanelCalisan | PanelSiradaki | PanelBirakan,
  a: Namer,
): Omit<BackgroundJob, "durum" | "anahtar" | "kaynak"> => {
  const command = g.komut ?? g.cmd ?? g.etiket;
  return {
    ad: taskName({ etiket: g.etiket, cmd: g.cmd, tur: g.tur }),
    komut: command,
    kisa: shortCommand(g.etiket && !humanLabel(g.etiket) ? g.etiket : command),
    sahip: ownerOf(g, a),
    ...(g.proje ? { proje: g.proje } : {}),
    ...(g.tahminMs ? { tahminMs: g.tahminMs, kosu: g.kosu } : {}),
    ...(g.tahminDusen ? { tahminDusen: true } : {}),
    pid: g.pid,
    ...(g.log ? { cikti: { tur: "log" as const, ad: g.log } } : {}),
  };
};

/** nazik paneli + ekip komutları → pencere listesi (çalışanlar, slotu bırakanlar, komutlar, sıradakiler). */
export function backgroundList(
  n: Throttle,
  commands: RoleCommand[],
  a: Namer,
  now: number,
  /** komutun çıktısı son ne zaman yazıldı (ms; bilinmiyorsa undefined) */
  lastWriting: (k: RoleCommand) => number | undefined = () => undefined,
): BackgroundJob[] {
  const worker: BackgroundJob[] = n.calisan.map((g) => ({
    ...throttleBase(g, a),
    anahtar: `n:${g.pid}`,
    kaynak: "nazik",
    durum: g.durum === "duraklatildi" ? "duraklatildi" : "calisiyor",
    ...((d) => (d ? { neden: d } : {}))(pauseReason(g)),
    ...(g.basladi !== undefined
      ? { basladi: g.basladi }
      : g.sureMs !== undefined
        ? { basladi: now - g.sureMs }
        : {}),
    ...(g.ilerleme ? { ilerleme: g.ilerleme } : {}),
  }));
  const releaser: BackgroundJob[] = n.birakilan.map((g) => ({
    ...throttleBase(g, a),
    anahtar: `n:${g.pid}`,
    kaynak: "nazik",
    durum: "birakti",
    neden: g.sahipOldu ? backgroundLibText.ownerClosed : backgroundLibText.orderReleased,
  }));
  // nazik'le başlatılmış arka plan komutu sırada zaten görünür: aynı işi iki kez gösterme.
  const throttleCommands = new Set(
    [...n.calisan, ...n.sirada].flatMap((g) => [g.komut ?? "", g.cmd ?? ""]),
  );
  const arka: BackgroundJob[] = commands
    .filter((k) => !sameAsThrottle(k.komut, throttleCommands))
    .map((k) => {
      const last = lastWriting(k);
      const silent = last !== undefined && now - last > SILENT_MS;
      return {
        anahtar: `k:${k.rol}:${k.id}`,
        kaynak: "komut",
        ad: commandName(k),
        komut: k.komut,
        kisa: shortCommand(k.komut),
        sahip: ownerOf({ rol: k.rol }, a),
        ...(k.proje ? { proje: k.proje } : {}),
        durum: silent ? "sessiz" : "calisiyor",
        ...(silent ? { neden: backgroundLibText.sonCikti(durationText(now - last!)) } : {}),
        basladi: Date.parse(k.zaman),
        cikti: { tur: "komut", rol: k.rol, id: k.id },
      } satisfies BackgroundJob;
    });
  const queued: BackgroundJob[] = n.sirada.map((g) => ({
    ...throttleBase(g, a),
    anahtar: `n:${g.pid}`,
    kaynak: "nazik",
    durum: "sirada",
    neden: backgroundLibText.sirada(g.yer),
    ...(g.beklemeMs !== undefined ? { basladi: now - g.beklemeMs } : {}),
  }));
  return [...worker, ...arka, ...releaser, ...queued];
}

/** Komutun çıktısı bu kadar yazılmadıysa "sessiz" (süreç sürüyor olabilir: deneme sunucusu). */
export const SILENT_MS = 5 * 60_000;

/** Arka plan komutu bir nazik işini mi sarıyor (sırada aynı komut var). */
/**
 * Arka plan komutunun adı: kategori ("Testler", "Derleme" …); kategori çıkmazsa çalışanın komuta
 * yazdığı açıklama (kendi sözü), o da yoksa "Komut".
 */
export function commandName(k: { komut: string; ad?: string }): string {
  const category = taskName({ cmd: k.komut });
  return category === "Komut" && k.ad?.trim() ? k.ad.trim() : category;
}

function sameAsThrottle(command: string, throttle: Set<string>): boolean {
  if (
    !/\b(?:nazik(?:[\/]cli\.mjs)?\s+calistir|throttle\s+run|nazik[\/]cli\.mjs\s+run)\b/i.test(
      command,
    )
  )
    return false;
  const plain = command.replace(/\s+/g, " ");
  for (const c of throttle) if (c && plain.includes(c.replace(/\s+/g, " "))) return true;
  return false;
}

/** Son biten nazik işleri → bölüm satırları. Test işinde geçti/düştü, diğerlerinde bitti/hata. */
export function finishedList(finished: PanelBiten[], a: Namer): BackgroundFinished[] {
  return finished.map((k) => {
    const test = k.tur === "test" || /test/i.test(k.etiket);
    const ok = k.kod === 0;
    const command = k.komut ?? k.cmd ?? k.etiket;
    return {
      anahtar: `b:${k.bitti}:${k.log ?? k.etiket}`,
      ad: taskName({ etiket: k.etiket, cmd: k.cmd, tur: k.tur }),
      komut: command,
      kisa: shortCommand(humanLabel(k.etiket) ? command : k.etiket),
      sahip: ownerOf(k, a),
      ...(k.proje ? { proje: k.proje } : {}),
      sureMs: k.sureMs,
      sonuc: test ? (ok ? "gecti" : "dustu") : ok ? "bitti" : "hata",
      kod: k.kod,
      bitti: k.bitti,
      ...(k.log ? { cikti: { tur: "log" as const, ad: k.log } } : {}),
    };
  });
}

/** "45 sn", "12 dk", "1 sa 5 dk" */
export function durationText(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} sn`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60
    ? `${minutes} dk`
    : `${Math.floor(minutes / 60)} sa${minutes % 60 ? ` ${minutes % 60} dk` : ""}`;
}

/** Saat sayacı: "4:05", "1:02:09". */
export function counter(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const s = seconds % 60;
  const d = Math.floor(seconds / 60) % 60;
  const hours = Math.floor(seconds / 3600);
  const two = (n: number) => String(n).padStart(2, "0");
  return hours ? `${hours}:${two(d)}:${two(s)}` : `${d}:${two(s)}`;
}

/**
 * Kalan süre metni (çalışan iş): render karelerinden ya da geçmiş tahmininden. Tahmin aşıldıysa
 * "tahmini aştı"; tahmin yoksa undefined (uydurulmaz).
 */
export function remainingText(
  is: BackgroundJob,
  now: number,
): { metin: string; asti?: boolean } | undefined {
  if (is.durum !== "calisiyor" && is.durum !== "duraklatildi") return undefined;
  if (is.ilerleme?.kalanMs !== undefined && is.ilerleme.bitis !== undefined)
    return {
      metin: backgroundLibText.remained(durationText(Math.max(0, is.ilerleme.bitis - now))),
    };
  if (!is.tahminMs || is.basladi === undefined) return undefined;
  const elapsed = now - is.basladi;
  if (elapsed < is.tahminMs)
    return { metin: backgroundLibText.remained(durationText(is.tahminMs - elapsed)) };
  return { metin: backgroundLibText.estimateExceeded(durationText(is.tahminMs)), asti: true };
}

/** İlerleme oranı (0–1): kareden ya da tahminden; bilinmiyorsa undefined. */
export function progressRatio(is: BackgroundJob, now: number): number | undefined {
  const i = is.ilerleme;
  if (i?.toplamKare) return Math.min(1, i.bitenKare / i.toplamKare);
  if (!is.tahminMs || is.basladi === undefined || is.durum === "sirada") return undefined;
  return Math.min(0.97, (now - is.basladi) / is.tahminMs);
}

/** Tahminin kaynağı: "geçmişte 3 koşu, medyan" metni için. */
export function estimateSource(
  is: Pick<BackgroundJob, "kosu" | "tahminDusen">,
): string | undefined {
  if (!is.kosu) return undefined;
  return backgroundLibText.fromRun(is.kosu, Boolean(is.tahminDusen));
}
