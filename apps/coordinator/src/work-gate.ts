// Çalışma kapısı (2026-11-27): bilgisayar açılınca ekip kullanıcı Workspace'i açmadan işe başlamaz.
// Görev Zamanlayıcı koordinatörü oturum açılışında penceresiz başlatır (scripts/start.ps1 -Sessiz);
// kapı kapalıyken token harcayan ya da ağır iş başlatan döngüler (devam mesajı, kuyruk, toplantı,
// özet, canlı güncelleme…) bekler, bekleyen kayıtlar silinmez.
// Kapı şu üç yoldan biriyle açılır ve süreç boyunca açık kalır:
//  1) Arayüz isteği: Workspace arayüzü (Electron penceresi ya da telefondaki/tarayıcıdaki sayfa)
//     görünürken `api/kapi` ile damga yazar (KAPI_ISTEGI). Bu süreç açıldıktan sonraki damga sayılır:
//     soğuk açılışta önceki oturumdan kalan damga kapıyı açmaz.
//  2) Uygulama içi yeniden başlatma: önceki koordinatör kapıyı açık bırakmış ve terminal sunucusu
//     aynıysa (bilgisayar kapanmadı, yalnız koordinatör yenilendi) kapı hemen açılır.
//  3) WORKSPACE_GATE=acik (elle/deneme).
// Durum her tik KAPI_DURUMU'na yazılır; başka yerel uygulamaların zamanlayıcıları da buna bakabilir
// (taze ve açıksa çalışır).
import { writeAtomic, readJson } from "./shutdown";
import { WORK_GATE_STATUS_KEYS, GATE_REQUEST_KEYS } from "@workspace/shared";
import { stateFile } from "@workspace/shared/yerlesim";

export const GATE_REQUEST = "kapi-istek.json";
export const GATE_STATUS = "calisma-kapisi.json";

export interface GateRequest {
  zaman: number;
  kaynak?: string;
}

export interface GateStatus {
  acik: boolean;
  /** Kapının açıldığı an (ms); kapalıysa null. */
  acildi: number | null;
  /** Durumun yazıldığı an: okuyucu bayat durumu (koordinatör kapalı) kapalı sayar. */
  zaman: number;
  /** Bağlı terminal sunucusu (pid@açılış); soğuk açılış ile yeniden başlatmayı ayırır. */
  sunucu: string | null;
  pid: number;
  neden: string | null;
}

export interface WorkGateDependency {
  stateDir: string;
  /** Bağlı terminal sunucusunun kimliği; bağlı değilse null. */
  sunucu: () => string | null;
  /** Bu koordinatör sürecinin açılış anı (ms). */
  baslangic: number;
  log?: { info(o: object, m: string): void };
  now?: () => number;
  pid?: number;
  /** "acik": kapı baştan açık (deneme ortamı, elle). */
  zorla?: string | undefined;
}

export class WorkGate {
  private acildi: number | null = null;
  private neden: string | null = null;
  private lastServer: string | null = null;
  private readonly bekleyenler: { delay: number; fn: () => void }[] = [];

  /** Önceki sürecin son durumu; açılışta bir kez okunur (bu süreç kapalıyken dosyayı ezer). */
  private readonly onceki: GateStatus | null;

  constructor(private readonly d: WorkGateDependency) {
    this.onceki = readJson<GateStatus>(stateFile(d.stateDir, GATE_STATUS), WORK_GATE_STATUS_KEYS);
    if (d.zorla === "acik") this.open("ortam");
  }

  private get now(): number {
    return this.d.now?.() ?? Date.now();
  }

  private yol(name: string): string {
    return stateFile(this.d.stateDir, name);
  }

  /** Kapı açık mı; `gecikmeMs` verilirse açılalı en az o kadar geçmiş olmalı (açılışta yığılma olmasın). */
  acik(delayMs = 0): boolean {
    return this.acildi !== null && this.now - this.acildi >= delayMs;
  }

  get openingAni(): number | null {
    return this.acildi;
  }

  /** Kapı açıldıktan `gecikmeMs` sonra bir kez çalışır (açıksa ilk tikte). */
  onOpen(fn: () => void, delayMs = 0): void {
    this.bekleyenler.push({ delay: delayMs, fn });
  }

  private open(reason: string): void {
    if (this.acildi !== null) return;
    this.acildi = this.now;
    this.neden = reason;
    this.d.log?.info({ neden: reason }, "work gate opened: the team can start working");
  }

  /** Periyodik: açılma koşullarını yoklar, bekleyen işleri sırası gelince çalıştırır, durumu yazar. */
  tick(): boolean {
    const server = this.d.sunucu();
    if (server) this.lastServer = server;
    if (this.acildi === null) {
      const request = readJson<GateRequest>(this.yol(GATE_REQUEST), GATE_REQUEST_KEYS);
      const previous = this.onceki;
      if (request && Number.isFinite(request.zaman) && request.zaman >= this.d.baslangic)
        this.open(`arayuz${request.kaynak ? `:${request.kaynak}` : ""}`);
      else if (
        previous?.acik &&
        server &&
        previous.sunucu === server &&
        previous.pid !== (this.d.pid ?? process.pid)
      )
        this.open("yeniden-baslatma");
    }
    if (this.acildi !== null)
      for (let i = 0; i < this.bekleyenler.length;) {
        const b = this.bekleyenler[i]!;
        if (this.acik(b.delay)) {
          this.bekleyenler.splice(i, 1);
          b.fn();
        } else i++;
      }
    const status: GateStatus = {
      acik: this.acildi !== null,
      acildi: this.acildi,
      zaman: this.now,
      // Bağlantı bir an koptuysa son bilinen sunucu yazılır (yeniden başlatma onunla karşılaştırır).
      sunucu: server ?? this.lastServer,
      pid: this.d.pid ?? process.pid,
      neden: this.neden,
    };
    writeAtomic(this.yol(GATE_STATUS), status, WORK_GATE_STATUS_KEYS);
    return status.acik;
  }
}

/** Arayüz ucu için: damgayı yazar (web süreci; `<DB klasörü>/ekip`). */
export function writeGateRequest(stateDir: string, source?: string, now = Date.now()): void {
  writeAtomic(
    stateFile(stateDir, GATE_REQUEST),
    { zaman: now, ...(source ? { kaynak: source } : {}) },
    GATE_REQUEST_KEYS,
  );
}

/**
 * Kapı açıldıktan sonra her döngünün bekleme süresi (ms): açılışta işler aynı anda yığılmaz, sırayla
 * başlar. Önce yarım işlerin devamı, sonra kullanıcının kararları ve kuyruk, en son ağır işler.
 * Kapı durumuna bakan dış zamanlayıcılar için önerilen bekleme `external`.
 */
export const GATE_DELAY = {
  devam: 0,
  onay: 10_000,
  awareness: 20_000,
  kuyruk: 30_000,
  gorev: 45_000,
  toplanti: 60_000,
  refresh: 90_000,
  logSummary: 120_000,
  external: 150_000,
  claudeVersion: 180_000,
  canli: 240_000,
  yedek: 300_000,
} as const;
