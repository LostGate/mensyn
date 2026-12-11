// Farkındalık döngüsü (koordinatör süreci): ekip anlık durumu + koordinatör oturumları + güncelleme
// kaydı + sağlık + main uçlarından olay üretir (farkindalik.ts), koordinatöre teslim eder
// (farkindalik-teslim.ts) ve `ekip durum` için durum dosyasını yazar (veri/ekip/farkindalik.json).
import { execFileSync } from "node:child_process";
import {
  storedRead,
  storedWrite,
  withNewKeys,
  withOldKeys,
  AWARENESS_FILE_KEYS,
  UPDATE_RECORD_KEYS,
} from "@workspace/shared";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { stateFile } from "@workspace/shared/yerlesim";
import type {
  TeamAction,
  TeamDelivered,
  TeamMessage,
  TeamOpenTask,
  TeamWaiting,
} from "@workspace/db";
import {
  EMPTY_STATUS,
  Awareness,
  type UpdateRecord,
  type PersistentStatus,
  type TickInput,
  type MemberInput,
  type TeamRefresh,
  type LedgerEntry,
} from "./awareness";
import { AwarenessSubmit } from "./awareness-submit";
import { questionKey } from "./worker-question";

export const AWARENESS_FILE = "farkindalik.json";
export const AWARENESS_TICK_MS = 5_000;
/** Canlı ekip satırı bu kadar eski durumu kullanmaz (döngü durmuş ya da kapı kapalı). */
export const LIVE_VIEW_MAX_AGE_MS = 60_000;
const MAIN_TICK_MS = 60_000;
/** Sağlık koşulu bu kadar sürmeden uyarı sayılmaz (açılış, kısa kopma). */
export const WARNING_DELAY_MS = 60_000;

export interface MemberInstant {
  id: string;
  open: boolean;
  busy: boolean;
  lastOutputAt: number;
  action?: TeamAction;
  yenileme?: TeamRefresh;
  /** Tur bitti ama iş sürüyor (member-waiting.ts). */
  waiting?: TeamWaiting;
  /** Son işini teslim etti, incelemede (member-waiting.ts); boşta sayılır. */
  delivered?: TeamDelivered;
  /** Turu bitmiş, açık görevi teslim edilmemiş (member-waiting.ts); boşta sayılır. */
  openTask?: TeamOpenTask;
}

export interface SessionLike {
  project: string | null;
  open: boolean;
  messages(): TeamMessage[];
  notify(text: string, silent?: boolean): boolean;
}

export interface AwarenessDependency {
  dosya: string;
  roles: { id: string; label: string }[];
  /** Terminal sunucusuna bağlı mı (değilse üye durumu bilinmez; tik atlanır). */
  bagli: () => boolean;
  members: () => MemberInstant[];
  memberMessages: () => TeamMessage[];
  /** İş defterinin kayıtları (is-defteri.ts); okunamazsa boş dizi dönmeli. */
  ledger?: () => LedgerEntry[];
  /** Açık onay kartları (teslim hatırlatması kartı açılmış işi atlar); verilmezse kart yok sayılır. */
  cards?: () => { role: string | null; createdAt: number }[];
  /** Başka kaynaklardan süren uyarılar (ör. Claude Code sürümü). */
  extraWarnings?: () => string[];
  oturumlar: () => SessionLike[];
  /** Oturuma bildirim (yoksa açılır); verilmezse var olan oturumlar arasında aranır. */
  notify?: (project: string | null, text: string, silent?: boolean) => boolean;
  guncelleme: () => UpdateRecord | null;
  /** İzlenecek depolar: ad → yol ve proje oturumu. */
  depolar: () => { ad: string; yol: string; proje: string | null }[];
  log: { warn: (o: object, m: string) => void; error: (o: object, m: string) => void };
  now?: () => number;
  /** Test: main ucu okuyucu. */
  readMain?: (path: string, old?: string) => { sha: string; konu: string; sayi?: number } | null;
}

export interface StatusView {
  guncellendi: string;
  bagli: boolean;
  uyeler: {
    id: string;
    label: string;
    /** waiting: tur bitti ama işi sürüyor (ağır iş, arka plan, açık görev); boşta sayılmaz. */
    durum: "calisiyor" | "onay" | "cevap" | "waiting" | "bosta" | "kapali";
    eylem?: string;
    /** durum "waiting" ise neyi beklediği. */
    waiting?: TeamWaiting;
    /** durum "bosta" ve son işi teslim edilip incelemedeyse. */
    delivered?: TeamDelivered;
    /** durum "bosta" ama defterde teslim edilmemiş açık görevi var (başlamadı ya da durdu). */
    openTask?: TeamOpenTask;
    sonEtkinlik: string | null;
    isler: { proje: string | null; ozet: string; verildi: string }[];
  }[];
  uyarilar: string[];
  sonGuncelleme: UpdateRecord | null;
  sonOlaylar: { tur: string; metin: string; zaman: string }[];
  kalici: PersistentStatus;
}

export function readGitMain(
  path: string,
  old?: string,
): { sha: string; konu: string; sayi?: number } | null {
  const git = (args: string[]) =>
    execFileSync("git", args, { cwd: path, windowsHide: true, timeout: 10_000 }).toString().trim();
  try {
    const [sha, ...topic] = git(["log", "-1", "--format=%H %s", "main"]).split(" ");
    if (!sha) return null;
    let number: number | undefined;
    if (old && old !== sha) {
      const n = Number(git(["rev-list", "--count", `${old}..${sha}`]));
      if (Number.isFinite(n) && n > 0) number = n;
    }
    return { sha, konu: topic.join(" "), ...(number ? { sayi: number } : {}) };
  } catch {
    return null;
  }
}

/** Dosya biçimi: yeni + eski adlar; güncelleme kaydının eski kopyası eski adlarla. */
export function storedAwareness(view: Omit<StatusView, never>): Record<string, unknown> {
  const out = storedWrite<Record<string, unknown>>(view, AWARENESS_FILE_KEYS);
  out.sonGuncelleme = withOldKeys(view.sonGuncelleme, UPDATE_RECORD_KEYS);
  return out;
}

export function readStatus(file: string): StatusView | null {
  try {
    const view = storedRead<StatusView>(
      JSON.parse(readFileSync(file, "utf8")),
      AWARENESS_FILE_KEYS,
    );
    // Güncelleme kaydı bellekte yeni adlıdır (db ayarıyla aynı); eski dosyadaki eski adlar çevrilir.
    view.sonGuncelleme = withNewKeys(view.sonGuncelleme, UPDATE_RECORD_KEYS);
    return view;
  } catch {
    return null;
  }
}

export class AwarenessLoop {
  readonly core: Awareness;
  readonly teslim: AwarenessSubmit;
  private warningFirst = new Map<string, number>();
  private lastMain = 0;
  private mainler: TickInput["mainler"] = {};
  private lastWritten = "";
  /** Son tikin durumu (bellekte; canlı ekip satırı bunu okur, team-line.ts). */
  private lastView: StatusView | null = null;
  private lastViewAt = 0;

  constructor(private readonly d: AwarenessDependency) {
    const old = readStatus(d.dosya)?.kalici;
    this.core = new Awareness(old ? { ...EMPTY_STATUS, ...old } : EMPTY_STATUS);
    // Yeniden başlatmadan önce süren uyarılar gecikmesini zaten doldurdu: sayaç sıfırdan başlarsa
    // ilk dakikada "kalktı", ardından yeniden "uyarı" bildirilirdi (her canlı güncellemede).
    for (const u of old?.uyarilar ?? []) this.warningFirst.set(u, this.now - WARNING_DELAY_MS);
    this.teslim = new AwarenessSubmit({
      notify:
        d.notify ??
        ((project, text, silent) => {
          const o =
            d.oturumlar().find((x) => x.project === project) ??
            d.oturumlar().find((x) => x.project === null);
          return o ? o.notify(text, silent) : false;
        }),
      openProjects: () =>
        d
          .oturumlar()
          .filter((o) => o.project !== null && o.open)
          .map((o) => o.project!),
    });
  }

  private get now(): number {
    return this.d.now?.() ?? Date.now();
  }

  /** Bellekteki son durum; döngü LIVE_VIEW_MAX_AGE_MS'den uzun süredir tik atmadıysa null (bayat). */
  liveView(): StatusView | null {
    if (!this.lastView || this.now - this.lastViewAt > LIVE_VIEW_MAX_AGE_MS) return null;
    return this.lastView;
  }

  /** Süren sağlık koşulları (UYARI_GECIKME_MS'den uzun sürenler uyarıdır). */
  private uyarilar(memberEntries: MemberInstant[]): string[] {
    const now = this.now;
    const conditions = this.d.bagli()
      ? memberEntries.filter((u) => !u.open).map((u) => `${this.ad(u.id)} terminal is closed`)
      : ["Cannot connect to the terminal server (team terminals not visible)"];
    try {
      conditions.push(...(this.d.extraWarnings?.() ?? []));
    } catch {
      // uyarı kaynağı okunamadı
    }
    for (const k of [...this.warningFirst.keys()])
      if (!conditions.includes(k)) this.warningFirst.delete(k);
    for (const k of conditions) if (!this.warningFirst.has(k)) this.warningFirst.set(k, now);
    return conditions.filter((k) => now - this.warningFirst.get(k)! >= WARNING_DELAY_MS);
  }

  /** Açık onay kartları; okunamazsa boş (hatırlatma kartı yok sayar). */
  private cards(read: NonNullable<AwarenessDependency["cards"]>): NonNullable<TickInput["cards"]> {
    try {
      return read();
    } catch (err) {
      this.d.log.warn({ err }, "could not read the approval cards");
      return [];
    }
  }

  private ad(id: string): string {
    return this.d.roles.find((r) => r.id === id)?.label ?? id;
  }

  tick(): void {
    const now = this.now;
    const raw = this.d.members();
    const warnings = this.uyarilar(raw);
    if (now - this.lastMain >= MAIN_TICK_MS) {
      this.lastMain = now;
      const read = this.d.readMain ?? readGitMain;
      const old = this.core.durum().mainler;
      const fresh: NonNullable<TickInput["mainler"]> = {};
      for (const r of this.d.depolar()) {
        if (!existsSync(r.yol)) continue;
        const end = read(r.yol, old[r.ad]);
        if (end) fresh[r.ad] = { ...end, proje: r.proje };
      }
      this.mainler = fresh;
    } else this.mainler = {};
    // Bağlantı yokken üye durumu sahte (hepsi meşgul): yalnız güncelleme ve sağlık işlenir.
    const connected = this.d.bagli();
    const memberEntries: MemberInput[] = connected
      ? raw
          .filter((u) => this.d.roles.some((r) => r.id === u.id))
          .map((u) => ({
            id: u.id,
            label: this.ad(u.id),
            open: u.open,
            busy: u.busy,
            onay: u.action?.kind === "onay",
            cevap: u.action?.kind === "cevap",
            ...(u.action?.kind === "cevap" && u.action.routedTo
              ? {
                  question: {
                    routedTo: u.action.routedTo,
                    key: questionKey(u.action),
                    ...(u.action.pending ? { pending: u.action.pending } : {}),
                  },
                }
              : {}),
            lastOutputAt: u.lastOutputAt,
            ...(u.waiting ? { waiting: u.waiting.kind } : {}),
            ...(u.openTask ? { openTask: u.openTask.no } : {}),
            ...(u.yenileme ? { yenileme: u.yenileme } : {}),
          }))
      : [];
    const events = this.core.tick({
      now,
      uyeler: memberEntries,
      assignments: this.d
        .oturumlar()
        .flatMap((o) => o.messages().map((message) => ({ proje: o.project, mesaj: message }))),
      memberMessages: connected ? this.d.memberMessages() : [],
      ...(this.d.ledger ? { ledger: this.d.ledger() } : {}),
      ...(this.d.cards ? { cards: this.cards(this.d.cards) } : {}),
      guncelleme: this.d.guncelleme(),
      uyarilar: warnings,
      mainler: this.mainler,
    });
    this.teslim.ekle(events);
    this.teslim.tick(now);
    this.yaz(raw, connected, warnings);
  }

  private yaz(raw: MemberInstant[], connected: boolean, warnings: string[]): void {
    const k = this.core.durum();
    const iso = (ms: number) => new Date(ms).toISOString();
    const view: Omit<StatusView, "guncellendi"> = {
      bagli: connected,
      uyeler: this.d.roles.map((r) => {
        const u = raw.find((x) => x.id === r.id);
        const status: StatusView["uyeler"][number]["durum"] =
          !connected || !u || !u.open
            ? "kapali"
            : u.action?.kind === "onay" || u.action?.kind === "cevap"
              ? u.action.kind
              : u.waiting
                ? "waiting"
                : u.busy
                  ? "calisiyor"
                  : "bosta";
        // Bekleyen üyenin arka plan eylemi bekleme satırında zaten var.
        const action =
          u?.action && u.action.kind !== "onay" && u.action.kind !== "cevap" && status !== "waiting"
            ? u.action
            : undefined;
        return {
          id: r.id,
          label: r.label,
          durum: status,
          ...(action ? { eylem: [action.kind, action.detail].filter(Boolean).join(" · ") } : {}),
          ...(status === "waiting" && u?.waiting ? { waiting: u.waiting } : {}),
          ...(status === "bosta" && u?.delivered ? { delivered: u.delivered } : {}),
          ...(status === "bosta" && u?.openTask ? { openTask: u.openTask } : {}),
          sonEtkinlik: u?.lastOutputAt ? iso(u.lastOutputAt) : null,
          isler: k.isler
            .filter((i) => i.uye === r.id)
            .map((i) => ({ proje: i.proje, ozet: i.ozet, verildi: iso(i.verildi) })),
        };
      }),
      uyarilar: warnings,
      sonGuncelleme: this.d.guncelleme(),
      sonOlaylar: k.sonOlaylar.map((o) => ({ tur: o.tur, metin: o.metin, zaman: iso(o.zaman) })),
      kalici: k,
    };
    this.lastView = { guncellendi: iso(this.now), ...view };
    this.lastViewAt = this.now;
    // Yalnız içerik değişince yazılır (son etkinlik zamanı her tikte değişmesin diye dahil).
    const content = JSON.stringify(view);
    if (content === this.lastWritten) return;
    this.lastWritten = content;
    try {
      const temporary = `${this.d.dosya}.tmp`;
      writeFileSync(
        temporary,
        // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
        JSON.stringify(storedAwareness({ guncellendi: iso(this.now), ...view }), null, 2),
        "utf8",
      );
      renameSync(temporary, this.d.dosya);
    } catch (error) {
      this.d.log.error({ err: error }, "could not write awareness state");
    }
  }
}

export const awarenessPath = (teamDir: string) => stateFile(teamDir, AWARENESS_FILE);
