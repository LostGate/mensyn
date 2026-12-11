// Terminal kapanınca ne yapılacağı (saf; terminals.ts onExit kullanır). 2026-11-30: Windows kapanırken
// terminaller 0x40010004 ile toplu kapandı, 3 sn sonraki yeniden açılışlar 0xC0000142 verdi ve eski
// kural bunu "sürüm açılmıyor" sayıp 2.1.329–332'yi kalıcı işaretledi. Artık:
//   - toplu konsol kapanması = Windows oturumu kapanıyor olabilir: pencere geçene dek yeniden açılmaz,
//     bu sırada gelen hızlı çıkış sürüm kanıtı değildir;
//   - ortam kodu (0xC0000142, 0x40010004) aralıklı yeniden denenir, oturum korunur; ancak ardışık
//     ORTAM_DENEME kez tekrarlarsa sürüm işaretlenir;
//   - diğer hızlı çıkışlar (ör. kod 1) yeni oturumla bir kez daha denenir, tekrarlarsa işaretlenir.
import { ENV_CODES } from "./claude-version";

/** Bu süreden önce sıfırdan farklı kodla kapanan açılış "hızlı çıkış"tır. */
export const QUICK_EXIT_MS = 30_000;
/**
 * Sürdürülen oturum bu süreden önce sıfırdan farklı kodla kapanırsa açılmamış sayılır: altı terminal
 * birden açılırken "No conversation found" 30 sn'yi aşıp aynı oturumla döngüye giriyordu (2026-12-11).
 */
export const RESUME_QUICK_EXIT_MS = 120_000;
/** Ortam kodlu hızlı çıkışta işaretlemeden önceki toplam deneme (aralıklı). */
export const ENV_ATTEMPT = 3;
/** Ortam kodlu yeniden denemeler arası bekleme (n. denemede n katı). */
export const ENV_INTERVAL_MS = 30_000;
/** Diğer kodlarla yeni oturumda kaç ardışık hızlı çıkışta işaretlenir. */
export const OTHER_ATTEMPT = 2;
/** Konsol oturumu sonlandırıldı (Windows oturum kapanışı / konsol ölümü). */
export const CONSOLE_CLOSED = 0x40010004;
/** Bu pencerede en az TOPLU_EN_AZ terminal KONSOL_KAPANDI ile kapanırsa toplu kapanış sayılır. */
export const BULK_WINDOW_MS = 2_000;
export const BULK_MIN = 2;
/** Toplu kapanıştan sonra yeniden açmadan önce bekleme; makine hâlâ açıksa kapanış değilmiş. */
export const SHUTDOWN_WAITING_MS = 60_000;

export const envCode = (code: number | undefined): boolean =>
  code !== undefined && ENV_CODES.has(code);

export interface OpeningInput {
  exitCode: number | undefined;
  /** Açılıştan kapanışa geçen süre. */
  sureMs: number;
  /** Kayıtlı oturum sürdürülerek açılmıştı. */
  resume: boolean;
  /** Otomatik kurulan sürüm (işaretlenebilir); package-lock exe'si ya da test exe'si değil. */
  otomatik: boolean;
  /** Toplu kapanış penceresi sürüyor. */
  kapanis: boolean;
  /** Çıktıda "No conversation found" görüldü: sürdürülen oturumun kaydı yok (süreden bağımsız). */
  oturumKayip?: boolean;
  /** Bu sürümde bu terminalin ardışık hızlı çıkışları (bu çıkış hariç). */
  onceki: { ortam: number; diger: number };
  /** Ortam kodlu denemeler arası taban bekleme (varsayılan ORTAM_ARALIK_MS). */
  intervalMs?: number;
}

export type OpeningDecision =
  /** Hızlı çıkış değil ya da kanıt yok: olağan akış (kopma sonrası yeniden açma / Enter). */
  | { tur: "olagan" }
  /** Kapanış sürüyor: sayılmaz, pencere geçince aynı oturumla açılır. */
  | { tur: "kapanis" }
  /** Ortam kodu: `gecikmeMs` sonra aynı oturumla yeniden dene. */
  | { tur: "ortam"; deneme: number; delayMs: number }
  /** Sürdürülen oturum açılmadı: yeni oturumla (sayılmaz). */
  | { tur: "oturumsuz" }
  /** Otomatik sürüm yeni oturumda hızlı çıktı: hemen bir kez daha. */
  | { tur: "yinele"; deneme: number }
  /** Tekrarlı ve kapanış dışı: sürümü işaretle, öncekine dön. */
  | { tur: "isaretle"; ortam: boolean };

export function openingDecision(g: OpeningInput): OpeningDecision {
  const fast = g.exitCode !== 0 && g.sureMs < QUICK_EXIT_MS;
  const lostResume =
    g.resume && g.exitCode !== 0 && (g.oturumKayip === true || g.sureMs < RESUME_QUICK_EXIT_MS);
  if (!fast && !lostResume) return { tur: "olagan" };
  // Konsol oturumu dışarıdan sonlandırıldı: açılış hatası değil, kopma (yeniden açma kapanışı bekler).
  if (g.exitCode === CONSOLE_CLOSED) return { tur: "olagan" };
  if (g.kapanis) return { tur: "kapanis" };
  if (envCode(g.exitCode)) {
    if (!fast) return { tur: "olagan" };
    const attempt = g.onceki.ortam + 1;
    if (attempt < ENV_ATTEMPT)
      return {
        tur: "ortam",
        deneme: attempt,
        delayMs: (g.intervalMs ?? ENV_INTERVAL_MS) * attempt,
      };
    return g.otomatik ? { tur: "isaretle", ortam: true } : { tur: "olagan" };
  }
  if (g.resume) return { tur: "oturumsuz" };
  if (!g.otomatik) return { tur: "olagan" };
  const attempt = g.onceki.diger + 1;
  return attempt < OTHER_ATTEMPT
    ? { tur: "yinele", deneme: attempt }
    : { tur: "isaretle", ortam: false };
}

/** Ekip düzeyinde toplu konsol kapanması (Windows oturumu kapanıyor olabilir). */
export class ShutdownWatcher {
  private closings: { rol: string; zaman: number }[] = [];
  private bitis = 0;

  constructor(private readonly s: { waitingMs?: () => number } = {}) {}

  /** Her terminal kapanışında çağrılır; toplu kapanış başladıysa true (ilk kez). */
  kaydet(role: string, exitCode: number | undefined, now = Date.now()): boolean {
    if (exitCode !== CONSOLE_CLOSED) return false;
    this.closings = this.closings.filter((k) => now - k.zaman < BULK_WINDOW_MS && k.rol !== role);
    this.closings.push({ rol: role, zaman: now });
    if (this.closings.length < BULK_MIN) return false;
    const fresh = now >= this.bitis;
    this.bitis = now + (this.s.waitingMs?.() ?? SHUTDOWN_WAITING_MS);
    return fresh;
  }

  /** Kapanış penceresinin kalan süresi (0: yok). */
  kalanMs(now = Date.now()): number {
    return Math.max(0, this.bitis - now);
  }
}
