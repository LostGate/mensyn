// Terminal oturumlarının otomatik temizlenmesi (2026-10-09): uzun açık kalan Claude Code oturumunun
// geçmişi şişince her adım limiti hızla yiyor. Boştaki terminalin bağlamı eşiği aşınca `/compact`
// yazılır: geçmiş kısa bir özete iner, üye proje bilgisini ve iş hafızasını kaybetmez (2026-10-10;
// önce `/clear`dı, her temizlikten sonra üye projeyi baştan okuyordu). Eşik 250k ve 15 dk boşta:
// iş arasında ekip arkadaşını ya da kullanıcıyı bekleyen üye silinmesin. Oturum kimliğini rolün
// SessionStart kancası oturumlar.json'a yazar (terminals.ts, OTURUM_KANCASI). Sıkıştırmadan sonra
// yeni asistan kaydı gelene kadar ölçüm eski değeri gösterir; o değerle yeniden sıkıştırılmaz.
// Meşgulken bağlam üst eşiği aşarsa işe dokunulmaz; bir kez "işin bitince notunu yaz" bilgisi gider.
// Otomatik sıfırlama (2026-10-18, kullanım raporu): çalışan boşa düşünce bağlamı 150k'yi aşmışsa,
// elinde açık iş, arka planda yardımcı ve commit'lenmemiş değişiklik yoksa önce kısa devir notu
// istenir, üye yeniden boşa düşünce oturum yeni oturumla açılır (ekip sifirla yolu). Engel varsa
// eski kural (250k + 15 dk → /compact) geçerli kalır.
// Sıfırlama sonrası devam (2026-10-20): devir notunu commit'leyip boşa düşen üyenin işi main'e
// girmeden kalıyordu. Sıfırlanan üyenin worktree'sinde teslim edilmemiş commit varsa yeni oturuma,
// açılıp boşa düşünce, notundan devam etmesi söylenir.
import { existsSync, readFileSync } from "node:fs";

export interface CleanupSetting {
  /** Otomatik temizlik açık mı (kapalıyken yalnız gösterge). */
  open: boolean;
  /** Bu kadar dakika boşta kalan terminal temizlenebilir. */
  bostaDk: number;
  /** Boştayken bu bağlamı (token) aşan oturum temizlenir; arayüzde de bu eşikte renk değişir. */
  esik: number;
  /** Meşgulken bu bağlamı aşan oturuma bir kez uyarı gider; arayüzde kırmızı. */
  uyariEsik: number;
  /** Boştaki çalışan bu bağlamı aşınca (engel yoksa) oturumu sıfırlanır. */
  sifirlaEsik: number;
  /** Sıfırlama için en az bu kadar dakika boşta (işin arası değil, gerçekten boş). */
  sifirlaBostaDk: number;
}

export const CLEANUP_DEFAULT: CleanupSetting = {
  open: true,
  bostaDk: 15,
  esik: 250_000,
  uyariEsik: 450_000,
  sifirlaEsik: 150_000,
  sifirlaBostaDk: 3,
};

/** Devir notu istendikten sonra üye hiç yanıt vermezse bu süre sonunda yine de sıfırlanır. */
export const HANDOVER_WAITING_MS = 10 * 60_000;

/** Sıfırlamadan sonra yeni oturum en az bu kadar açık ve boşta olunca devam mesajı gider. */
export const CONTINUE_DELAY_MS = 30_000;
/** Yeni oturum bu sürede boşa düşmediyse devam mesajı düşer. */
export const CONTINUE_LIFETIME_MS = 15 * 60_000;

/** Temizlik komutu: geçmiş özetlenir, silinmez. */
export const CLEANUP_COMMAND = "/compact";

/** Temizlik sonrası aynı terminal bu süre yeniden temizlenmez (ölçüm gecikirse döngü olmasın). */
export const WAITING_MS = 30 * 60_000;

/** `<ekip klasörü>\temizlik.json` (varsa) varsayılanların üstüne yazılır; geçersiz alanlar yok sayılır. */
export function readCleanupSetting(file: string): CleanupSetting {
  if (!existsSync(file)) return { ...CLEANUP_DEFAULT };
  let raw: Record<string, unknown> = {};
  try {
    raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  } catch {
    return { ...CLEANUP_DEFAULT };
  }
  const number = (k: keyof CleanupSetting, min: number) => {
    const v = raw[k];
    return typeof v === "number" && Number.isFinite(v) && v >= min
      ? v
      : (CLEANUP_DEFAULT[k] as number);
  };
  return {
    open:
      typeof (raw.open ?? raw.acik) === "boolean"
        ? ((raw.open ?? raw.acik) as boolean)
        : CLEANUP_DEFAULT.open,
    bostaDk: number("bostaDk", 0.1),
    esik: number("esik", 1000),
    uyariEsik: number("uyariEsik", 1000),
    sifirlaEsik: number("sifirlaEsik", 1000),
    sifirlaBostaDk: number("sifirlaBostaDk", 0.1),
  };
}

export type ContextLevel = "normal" | "esik" | "uyari";
export function contextLevel(context: number | null, setting: CleanupSetting): ContextLevel {
  if (context === null) return "normal";
  return context >= setting.uyariEsik ? "uyari" : context >= setting.esik ? "esik" : "normal";
}

export interface MemberCleanup {
  /** Meşgul + üst eşik uyarısı gönderildi (bağlam eşiğin altına inince sıfırlanır). */
  warned: boolean;
  /** Bu zamana kadar yeni temizlik başlatılmaz. */
  waitingEnd: number;
  /** Son temizlikteki ölçüm: yeni asistan kaydı gelene kadar ölçüm bu değerde kalır, sayılmaz. */
  cleanedContext?: number | null;
  /** Otomatik sıfırlama için devir notu istendiği an (ms); yoksa null. */
  handoverRequested?: number | null;
}

export const emptyCleanup = (): MemberCleanup => ({ warned: false, waitingEnd: 0 });

export interface MemberMeasurement {
  open: boolean;
  busy: boolean;
  context: number | null;
  /** Son transcript kaydından / klavye girdisinden bu yana geçen süre. */
  bostaMs: number;
  /** Son tur bittiğinde arka planda süren yardımcı ajan sayısı. */
  pendingHelper?: number;
  /**
   * Sıfırlamaya engel (açık iş, kirli worktree, koordinatör…); null: engel yok. Verilmemişse
   * (undefined) sıfırlama yapılmaz.
   */
  resetBlocker?: string | null | undefined;
}

export type CleanupAction =
  { kind: "temizle" } | { kind: "uyar" } | { kind: "devir" } | { kind: "sifirla" };

/** Bu ölçüm sıfırlama adayı mı (engel hariç; engel denetimi pahalı, yalnız adaylara yapılır). */
export function resetCandidate(
  d: MemberCleanup,
  o: MemberMeasurement,
  setting: CleanupSetting,
  now: number,
): boolean {
  if (!setting.open || !o.open || o.busy || o.context === null) return false;
  if (d.cleanedContext != null && o.context === d.cleanedContext) return false;
  return (
    now >= d.waitingEnd &&
    o.context >= setting.sifirlaEsik &&
    o.bostaMs >= setting.sifirlaBostaDk * 60_000 &&
    (o.pendingHelper ?? 0) === 0
  );
}

/** Saf karar: ölçüm + önceki durum → yeni durum ve (varsa) eylem. */
export function cleanupDecision(
  d: MemberCleanup,
  o: MemberMeasurement,
  setting: CleanupSetting,
  now: number,
): { status: MemberCleanup; action: CleanupAction | null } {
  if (!o.open || !setting.open) return { status: d, action: null };
  // Sıkıştırılmış oturumun eski ölçümü: yeni kayıt gelene kadar bağlam küçük sayılır.
  const old = d.cleanedContext != null && o.context === d.cleanedContext;
  if (!old && d.cleanedContext != null) d = { ...d, cleanedContext: null };
  const context = old ? 0 : (o.context ?? 0);
  const warned = o.context !== null && context < setting.esik ? false : d.warned;
  if (o.busy) {
    // Devir notu yazılırken üye meşgul: devir kaydı korunur.
    if (context >= setting.uyariEsik && !warned)
      return { status: { ...d, warned: true }, action: { kind: "uyar" } };
    return { status: { ...d, warned: warned }, action: null };
  }
  if (resetCandidate(d, o, setting, now) && o.resetBlocker === null) {
    const handover = d.handoverRequested ?? null;
    if (handover === null)
      return {
        status: { ...d, warned: warned, handoverRequested: now },
        action: { kind: "devir" },
      };
    // Üye notu yazıp yeniden boşa düştü (son etkinlik devirden sonra) ya da hiç yanıt vermedi.
    if (now - o.bostaMs > handover + 5_000 || now - handover >= HANDOVER_WAITING_MS)
      return {
        status: {
          warned: false,
          waitingEnd: now + WAITING_MS,
          cleanedContext: o.context,
          handoverRequested: null,
        },
        action: { kind: "sifirla" },
      };
    return { status: { ...d, warned: warned }, action: null };
  }
  // Aday değil ya da engel var: bekleyen devir düşer (yeni iş geldi, kirli kaldı…).
  if (d.handoverRequested != null && (o.resetBlocker || (o.pendingHelper ?? 0) > 0))
    d = { ...d, handoverRequested: null };
  if (now >= d.waitingEnd && context >= setting.esik && o.bostaMs >= setting.bostaDk * 60_000) {
    return {
      status: { warned: false, waitingEnd: now + WAITING_MS, cleanedContext: o.context },
      action: { kind: "temizle" },
    };
  }
  return { status: { ...d, warned: warned }, action: null };
}

/**
 * Boştaki bu oturum özetlenmeyi mi bekliyor (eşik üstü, boşta süresi henüz dolmamış olabilir)?
 * Bekleyen varken bilgisayar uyumamalı: 2026-10-18 gecesi son işten 3 dk sonra uykuya geçti,
 * 15 dk boşta şartı hiç dolmadı ve 400k'lık oturumlar sabaha kadar özetlenmedi.
 */
export function cleanupWaiting(
  d: MemberCleanup,
  o: MemberMeasurement,
  setting: CleanupSetting,
  now: number,
): boolean {
  if (!setting.open || !o.open || o.busy || o.context === null) return false;
  if (d.cleanedContext != null && o.context === d.cleanedContext) return false;
  return o.context >= setting.esik && now >= d.waitingEnd;
}

const k = (n: number) => `${Math.round(n / 1000)}k`;

/** Not yalnız üyenin kendi worktree'sine; ana checkout her an temiz kalmalı (teslimler durmasın). */
export function warningMessage(context: number): string {
  return (
    `[Mensyn info] Your context is ${k(context)} tokens. Keep working; when you finish this job, write your status ` +
    `in 2 lines to the repo's .memory\\status.md in your own worktree (your .worktrees folder) ` +
    `and commit it. Your session will be summarized automatically once you go idle; do not write to the main checkout.`
  );
}

/** Otomatik sıfırlamadan önce boştaki üyeye giden kısa devir isteği. */
export function handoverMessage(context: number): string {
  return (
    `[Mensyn] You are idle and your context is ${k(context)} tokens; your session will be reset with a new ` +
    `session in a few minutes. If anything from your last job needs to be continued, write 2-3 lines to the ` +
    `repo's .memory\\status.md in your own worktree and commit it; otherwise do nothing. ` +
    `Do not write a reply and do not start new work.`
  );
}

/** Sıfırlanan üyenin yeni oturumuna: teslim edilmemiş işi notundan sürdürmesi. */
export function resetContinueMessage(pending: string): string {
  return (
    `[Mensyn] [continue] Your session was renewed. There is undelivered work in your worktree (${pending}). ` +
    `Read the handoff note in the repo's .memory\\status.md and the latest commits; if the work is unfinished, finish it ` +
    `and merge it with calisma teslim, then write the result to the coordinator. If the work is waiting on an approval card or ` +
    `there is nothing to do, do nothing.`
  );
}

/** Temizleyicinin ihtiyaç duyduğu ekip yüzeyi (TeamTerminals; testte sahte). */
export interface CleanableTeam {
  measurements(now: number): ({ id: string } & MemberMeasurement)[];
  submit(id: string, text: string): boolean;
  /** Oturumu yeni oturumla açar (yoksa sıfırlama yapılmaz). */
  newSession?(id: string): boolean;
}

export interface CleanupRecord {
  id: string;
  event: "temizlendi" | "uyari" | "devir" | "sifirlandi" | "devam";
  time: string;
  detail?: string;
}

export class SessionCleaner {
  private readonly states = new Map<string, MemberCleanup>();
  private readonly lastMeasurement = new Map<string, number | null>();
  /** Sıfırlanıp devam mesajı bekleyen üyeler: sıfırlama anı ve bekleyen iş. */
  private readonly continuations = new Map<string, { time: number; pending: string }>();
  readonly kayitlar: CleanupRecord[] = [];
  /** Son turda özetlenmeyi bekleyen boştaki oturumlar (uyku engelleme için). */
  bekleyenler: string[] = [];

  constructor(
    private readonly team: CleanableTeam,
    private readonly opts: {
      settingFile: string;
      log?: { info: (o: object, m: string) => void };
      /** Üyenin sıfırlanmasına engel (null: yok). Verilmezse otomatik sıfırlama kapalı. */
      resetBlocker?: (id: string) => string | null;
      /** Sıfırlanacak üyenin teslim edilmemiş işi (yoksa null): varsa yeni oturuma devam mesajı. */
      submitPending?: (id: string) => string | null;
    },
  ) {}

  ayar(): CleanupSetting {
    return readCleanupSetting(this.opts.settingFile);
  }

  /** Arayüz için: bağlam boyutu ve seviye. */
  indicator(id: string, setting = this.ayar()): { context: number | null; level: ContextLevel } {
    const context = this.lastMeasurement.get(id) ?? null;
    return { context: context, level: contextLevel(context, setting) };
  }

  private kaydet(id: string, event: CleanupRecord["event"], now: number, detail?: string): void {
    this.kayitlar.push({
      id,
      event: event,
      time: new Date(now).toISOString(),
      ...(detail ? { detail: detail } : {}),
    });
    if (this.kayitlar.length > 100) this.kayitlar.shift();
    this.opts.log?.info({ role: id, olay: event, detail: detail }, "session cleanup");
  }

  tick(now = Date.now()): void {
    const setting = this.ayar();
    const pending: string[] = [];
    for (const o of this.team.measurements(now)) {
      const proceed = this.continuations.get(o.id);
      if (proceed) {
        if (now - proceed.time > CONTINUE_LIFETIME_MS) this.continuations.delete(o.id);
        else if (o.open && !o.busy && now - proceed.time >= CONTINUE_DELAY_MS) {
          if (this.team.submit(o.id, resetContinueMessage(proceed.pending))) {
            this.continuations.delete(o.id);
            this.kaydet(o.id, "devam", now, proceed.pending);
          }
        }
      }
      const before = this.states.get(o.id) ?? emptyCleanup();
      // Engel denetimi (git status, iş listesi) yalnız adaylara ya da devri bekleyene yapılır.
      const audit =
        !!this.opts.resetBlocker &&
        !!this.team.newSession &&
        (resetCandidate(before, o, setting, now) || before.handoverRequested != null);
      if (audit) o.resetBlocker = this.opts.resetBlocker!(o.id);
      const { status: status, action: action } = cleanupDecision(before, o, setting, now);
      this.states.set(o.id, status);
      if (cleanupWaiting(status, o, setting, now)) pending.push(o.id);
      // Sıkıştırılmış oturumun eski ölçümü gösterilmez.
      const old = status.cleanedContext != null && o.context === status.cleanedContext;
      this.lastMeasurement.set(o.id, old ? null : o.context);
      if (!action) continue;
      if (action.kind === "uyar") {
        this.team.submit(o.id, warningMessage(o.context ?? 0));
        this.kaydet(o.id, "uyari", now, `${o.context ?? 0} token`);
      } else if (action.kind === "devir") {
        this.team.submit(o.id, handoverMessage(o.context ?? 0));
        this.kaydet(o.id, "devir", now, `${o.context ?? 0} token`);
      } else if (action.kind === "sifirla") {
        // Notu yazılmış ama teslim edilmemiş iş: sıfırlamadan önce bakılır.
        const pending = this.opts.submitPending?.(o.id) ?? null;
        const ok = this.team.newSession?.(o.id) ?? false;
        if (ok && pending) this.continuations.set(o.id, { time: now, pending: pending });
        this.kaydet(o.id, "sifirlandi", now, `${o.context ?? 0} token${ok ? "" : " (failed)"}`);
      } else {
        this.team.submit(o.id, CLEANUP_COMMAND);
        this.kaydet(o.id, "temizlendi", now, `${o.context ?? 0} token`);
      }
    }
    this.bekleyenler = pending;
  }
}
