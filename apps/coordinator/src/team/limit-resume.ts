// Limit sonrası devam (2026-12-02): çalışan ya da koordinatör oturumu kullanım limitine çarpınca
// Claude Code konuşma kaydına modelsiz bir asistan kaydı yazar ("You've hit your 5-hour limit · resets
// 7:30am (Europe/Istanbul)", isApiErrorMessage, quotaLimits.resetsAt). Bekçi bu kaydı kayıt sonundan
// okur, sıfırlanma saatini kalıcı dosyaya yazar; saat + pay geldiğinde oturum hâlâ limitte kaldıysa
// tek "[System] … continue" mesajı gönderir ve genel koordinatöre özet düşer.
// Claude Code çoğu zaman sıfırlanınca kendisi devam eder ("Usage limit reset · continuing
// automatically"): pay bu yüzden var; o devam ederse kayıtta yeni tur görünür, mesaj gitmez.
// Boştaki oturum uyandırılmaz: yalnız son anlamlı kaydı limit hatası olan oturuma gider.
import {
  closeSync,
  existsSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { storedRead, storedWrite, LIMIT_FILE_KEYS } from "@workspace/shared";
import type { Logger } from "../logger";

export const LIMIT_FILE = "limit-bekleyen.json";
/** Sıfırlanmadan sonra bekleme payı (Claude Code'un kendi devamına ~1 dk yetiyor). */
export const RESET_SHARE_MS = 5 * 60_000;
/** Sıfırlanma saati çıkarılamazsa (ya da gönderim yine limite çarptıysa ve yeni saat yoksa) yoklama aralığı. */
export const POLL_MS = 15 * 60_000;
/** Kayıt sonundan okunan bayt: limit kaydı ve sonrası küçük sistem kayıtlarıdır. */
export const QUEUE_BYTE = 256 * 1024;
export const CONTINUE_TEXT = "[System] The usage limit has reset; continue where you left off.";
export const DEFAULT_TIMEZONE = "Europe/Istanbul";

/** Kayıttaki limit durumu: son anlamlı kayıt limit hatası. */
export interface LimitRecord {
  /** Limit kaydının zamanı (ISO). */
  zaman: string;
  /** Sıfırlanma anı (ISO); çıkarılamadıysa null. */
  sifirlanma: string | null;
  /** Claude Code'un yazdığı metin (ör. "You've hit your 5-hour limit · resets 7:30am (Europe/Istanbul)"). */
  metin: string;
  /** quotaLimits.rateLimitType (five_hour, seven_day…); yoksa yok. */
  tur?: string;
}

interface TranscriptRecord {
  type?: string;
  timestamp?: string;
  isMeta?: boolean;
  isApiErrorMessage?: boolean;
  error?: string;
  apiErrorStatus?: number;
  quotaLimits?: { status?: string; resetsAt?: number; rateLimitType?: string };
  message?: { model?: string; content?: unknown };
}

const LIMIT_TEXT =
  /hit your .{0,40}limit|usage limit reached|limit reached|session limit|weekly limit|5-hour limit|out of (extra )?usage/i;

function getText(k: TranscriptRecord): string {
  const c = k.message?.content;
  if (typeof c === "string") return c;
  if (!Array.isArray(c)) return "";
  return c
    .map((b) =>
      b && typeof b === "object" && (b as { type?: string }).type === "text"
        ? String((b as { text?: unknown }).text ?? "")
        : "",
    )
    .join(" ")
    .trim();
}

/** Kayıt bir kullanım limiti hatası mı (Claude Code'un modelsiz yazdığı API hata kaydı). */
export function isLimitRecord(k: TranscriptRecord): boolean {
  if (k.type !== "assistant" || !k.isApiErrorMessage) return false;
  if (k.error === "rate_limit" || k.quotaLimits?.status === "rejected") return true;
  return LIMIT_TEXT.test(getText(k));
}

// --- Saat dilimi ---

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** `tz` saat diliminde `utcMs` anının duvar saati parçaları. */
function wallHour(
  utcMs: number,
  tz: string,
): { y: number; m: number; d: number; h: number; min: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(new Date(utcMs))
      .map((x) => [x.type, x.value]),
  );
  return { y: +p.year!, m: +p.month!, d: +p.day!, h: +p.hour! % 24, min: +p.minute! };
}

/** `tz` dilimindeki duvar saatinin UTC anı (yaz saati geçişi için iki tur düzeltme). */
export function duvardanUtc(
  y: number,
  m: number,
  d: number,
  h: number,
  min: number,
  tz: string,
): number {
  const target = Date.UTC(y, m - 1, d, h, min);
  let t = target;
  for (let i = 0; i < 2; i++) {
    const w = wallHour(t, tz);
    t += target - Date.UTC(w.y, w.m - 1, w.d, w.h, w.min);
  }
  return t;
}

function validSlice(tz: string | undefined): string {
  if (!tz) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

/**
 * Limit metninden sıfırlanma anı (ms). Biçimler: "…|1793640600" (eski, epoch sn), "resets in 2h 30m",
 * "resets Dec 4, 3pm (Europe/Istanbul)", "resets 7:30am (Europe/Istanbul)", "resets 5am", "resets 19:30".
 * Duvar saati kayıt anından sonraki ilk karşılığına oturur; dilim yazmıyorsa Europe/Istanbul.
 */
export function fromTextReset(text: string, recordMs: number): number | null {
  const epoch = /\|\s*(\d{10,13})\b/.exec(text);
  if (epoch) {
    const n = Number(epoch[1]);
    return n < 1e12 ? n * 1000 : n;
  }
  const r = /\bresets?\s+(.+)$/i.exec(text);
  if (!r) return null;
  let body = r[1]!.trim();
  const duration = /^in\s+(?:(\d+)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?/i.exec(
    body,
  );
  if (duration && (duration[1] || duration[2]))
    return recordMs + (Number(duration[1] ?? 0) * 60 + Number(duration[2] ?? 0)) * 60_000;
  const slice = /\(([A-Za-z_]+(?:\/[A-Za-z_+\-0-9]+)+|UTC)\)/.exec(body);
  const tz = validSlice(slice?.[1]);
  body = body.replace(/^at\s+/i, "");
  const date = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(?:at\s+)?/i.exec(body);
  let month: number | null = null;
  let day: number | null = null;
  if (date) {
    const i = MONTHS.indexOf(date[1]!.toLowerCase());
    if (i >= 0) {
      month = i + 1;
      day = Number(date[2]);
      body = body.slice(date[0].length);
    }
  }
  const s = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(body);
  if (!s || (!s[2] && !s[3])) return null;
  let h = Number(s[1]);
  const min = Number(s[2] ?? 0);
  const ap = s[3]?.toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  if (ap === "am" && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  const w = wallHour(recordMs, tz);
  if (month !== null && day !== null) {
    let t = duvardanUtc(w.y, month, day, h, min, tz);
    // Yıl yazmaz: bir günden fazla geride kaldıysa gelecek yıl (Aralık → Ocak).
    if (t < recordMs - 86_400_000) t = duvardanUtc(w.y + 1, month, day, h, min, tz);
    return t;
  }
  let t = duvardanUtc(w.y, w.m, w.d, h, min, tz);
  if (t <= recordMs) {
    const tomorrow = wallHour(recordMs + 86_400_000, tz);
    t = duvardanUtc(tomorrow.y, tomorrow.m, tomorrow.d, h, min, tz);
  }
  return t;
}

/** Limit kaydının sıfırlanma anı: quotaLimits.resetsAt (kesin) yoksa metinden. */
export function extractReset(k: TranscriptRecord): number | null {
  const r = k.quotaLimits?.resetsAt;
  if (typeof r === "number" && r > 0) return r < 1e12 ? r * 1000 : r;
  const recordMs = Date.parse(k.timestamp ?? "");
  return fromTextReset(getText(k), Number.isFinite(recordMs) ? recordMs : Date.now());
}

/**
 * Kayıt satırlarından limit durumu (saf). Son anlamlı kayıt limit hatasıysa onu döner; sonrasında
 * gerçek model kaydı ya da istem (kullanıcı, ekip mesajı, Claude Code'un kendi devam istemi) varsa
 * null: oturum devam etti ya da tur sürüyor. Yardımcı ajan (sidechain) kayıtları sayılmaz.
 */
export function limitStatus(lines: string[]): LimitRecord | null {
  let last: LimitRecord | null = null;
  for (const line of lines) {
    if (!line.trim()) continue;
    let k: TranscriptRecord & { isSidechain?: boolean };
    try {
      k = JSON.parse(line) as TranscriptRecord & { isSidechain?: boolean };
    } catch {
      continue;
    }
    if (k.isSidechain) continue;
    if (k.type === "assistant") {
      if (isLimitRecord(k)) {
        const s = extractReset(k);
        last = {
          zaman: k.timestamp ?? new Date().toISOString(),
          sifirlanma: s === null ? null : new Date(s).toISOString(),
          metin: getText(k).slice(0, 300),
          ...(k.quotaLimits?.rateLimitType ? { tur: k.quotaLimits.rateLimitType } : {}),
        };
      } else if (k.message?.model !== "<synthetic>") last = null;
    } else if (k.type === "user" && !k.isMeta) last = null;
  }
  return last;
}

/** Dosya sonundan limit durumu; boyut ve zaman değişmediyse önceki sonuç. */
export class LimitQueue {
  private anahtar = "";
  private sonuc: LimitRecord | null = null;

  constructor(private readonly byte = QUEUE_BYTE) {}

  oku(path: string | null): LimitRecord | null {
    if (!path) return null;
    let st;
    try {
      st = statSync(path);
    } catch {
      return null;
    }
    const key = `${path}|${st.size}|${st.mtimeMs}`;
    if (key === this.anahtar) return this.sonuc;
    const head = Math.max(0, st.size - this.byte);
    const buf = Buffer.alloc(st.size - head);
    const fd = openSync(path, "r");
    try {
      readSync(fd, buf, 0, buf.length, head);
    } finally {
      closeSync(fd);
    }
    const lines = buf.toString("utf8").split("\n");
    if (head > 0) lines.shift(); // yarım ilk satır
    this.sonuc = limitStatus(lines);
    this.anahtar = key;
    return this.sonuc;
  }
}

// --- Kalıcı kayıt ---

export interface BekleyenLimit {
  /** Oturum anahtarı: çalışan rolü ("calisan1") ya da koordinatör ("koordinator", "koordinator@<slug>"). */
  id: string;
  /** Okunur ad (Pixel, Koordinatör…). */
  ad: string;
  /** Claude Code oturum kimliği (oturum yenilenince kayıt düşer). */
  sid: string;
  /** Limit kaydının zamanı (ISO). */
  record: string;
  sifirlanma: string | null;
  metin: string;
  tur?: string;
  /** İlk görüldüğü an (ISO). */
  algilandi: string;
  /** Son devam mesajı: ne zaman, hangi limit kaydına karşı. */
  gonderim?: { zaman: string; record: string };
  /** Bu limit dizisinde gönderilen devam mesajı sayısı. */
  deneme: number;
}

export interface LimitFile {
  surum: 1;
  guncellendi: string;
  bekleyenler: BekleyenLimit[];
  /** Son devam turu: zaman ve devam ettirilen oturum adları. */
  sonDevam?: { zaman: string; oturumlar: string[] };
}

export function readLimit(file: string): LimitFile | null {
  if (!existsSync(file)) return null;
  try {
    const d = storedRead<LimitFile>(JSON.parse(readFileSync(file, "utf8")), LIMIT_FILE_KEYS);
    return Array.isArray(d.bekleyenler) ? d : null;
  } catch {
    return null;
  }
}

function writeLimit(file: string, d: LimitFile): void {
  // alan 12: eski anahtarlar da yazılır (eski süreçler ve geri alma)
  writeFileSync(`${file}.tmp`, JSON.stringify(storedWrite(d, LIMIT_FILE_KEYS), null, 2));
  renameSync(`${file}.tmp`, file);
}

/**
 * Devam mesajının gideceği an (ms). Saat biliniyor ve son gönderimden sonraysa saat + pay; değilse
 * (saat yok ya da gönderim yine limite çarptı ve yeni saat gelmedi) son olaydan YOKLAMA_MS sonra.
 */
export function nextAttempt(b: BekleyenLimit): number {
  const submission = b.gonderim ? Date.parse(b.gonderim.zaman) : 0;
  const s = b.sifirlanma ? Date.parse(b.sifirlanma) : NaN;
  if (Number.isFinite(s) && s > submission) return s + RESET_SHARE_MS;
  return Math.max(Date.parse(b.record) || 0, submission) + POLL_MS;
}

// --- Bekçi ---

export interface LimitSession {
  id: string;
  ad: string;
  /** Oturum kimliği ve konuşma kaydı yolu (bulunamadıysa null). */
  sid: string | null;
  dosya: string | null;
  /** Şu an tur sürüyor / onay bekliyor: mesaj gönderilmez (sırası gelince yeniden bakılır). */
  busy: boolean;
  /** Devam mesajını gönderir; gönderilemezse false. */
  gonder: (text: string) => boolean;
  /** Genel koordinatör: özet ayrı bildirim yerine kendi devam mesajına eklenir. */
  summaryTakes?: boolean;
}

export interface LimitWatcherDependency {
  dosya: string;
  oturumlar: () => LimitSession[];
  /** Genel koordinatöre özet (devam ettirilen oturum yoksa çağrılmaz). */
  notify: (text: string) => void;
  log: Logger;
  now?: () => number;
}

export function summaryText(names: string[]): string {
  return `Limit reset, ${names.length} ${names.length === 1 ? "session" : "sessions"} resumed: ${names.join(", ")}.`;
}

export class LimitWatcher {
  private readonly queues = new Map<string, LimitQueue>();
  private lastWritten = "";

  constructor(private readonly d: LimitWatcherDependency) {}

  private get now(): number {
    return this.d.now?.() ?? Date.now();
  }

  private queue(id: string): LimitQueue {
    let k = this.queues.get(id);
    if (!k) this.queues.set(id, (k = new LimitQueue()));
    return k;
  }

  /** Kayıtları okur, bekleyenleri günceller, vakti gelenlere devam mesajı gönderir; gönderilen kimlikleri döner. */
  tick(): string[] {
    const now = this.now;
    const nowIso = new Date(now).toISOString();
    const old = readLimit(this.d.dosya);
    const previous = new Map((old?.bekleyenler ?? []).map((b) => [b.id, b]));
    const pending: BekleyenLimit[] = [];
    const time: { o: LimitSession; b: BekleyenLimit }[] = [];
    for (const o of this.d.oturumlar()) {
      const l = o.sid ? this.queue(o.id).oku(o.dosya) : null;
      const p = previous.get(o.id);
      if (!l || !o.sid) {
        if (p?.gonderim) this.d.log.info({ id: o.id }, "limit: session resumed");
        continue;
      }
      const same = p && p.sid === o.sid ? p : undefined;
      if (same?.gonderim && same.gonderim.record !== l.zaman)
        this.d.log.info(
          { id: o.id, sifirlanma: l.sifirlanma, deneme: same.deneme },
          "limit: continue message hit the limit again, waiting for a new time",
        );
      const b: BekleyenLimit = {
        id: o.id,
        ad: o.ad,
        sid: o.sid,
        record: l.zaman,
        sifirlanma: l.sifirlanma,
        metin: l.metin,
        ...(l.tur ? { tur: l.tur } : {}),
        algilandi: same?.algilandi ?? nowIso,
        ...(same?.gonderim ? { gonderim: same.gonderim } : {}),
        deneme: same?.deneme ?? 0,
      };
      if (!same)
        this.d.log.info(
          { id: o.id, sifirlanma: l.sifirlanma, metin: l.metin },
          "limit: session at the limit",
        );
      pending.push(b);
      if (now >= nextAttempt(b) && !o.busy) time.push({ o, b });
    }

    // Önce diğerleri; özet alan (genel koordinatör) en sonda, özet kendi mesajına eklenir.
    time.sort((x, y) => Number(!!x.o.summaryTakes) - Number(!!y.o.summaryTakes));
    const sent: string[] = [];
    const names: string[] = [];
    let summaryGiven = false;
    for (const { o, b } of time) {
      let text = CONTINUE_TEXT;
      if (o.summaryTakes && names.length) {
        text += `\n${summaryText([...names, o.ad])}`;
        summaryGiven = true;
      }
      let ok = false;
      try {
        ok = o.gonder(text);
      } catch (error) {
        this.d.log.warn({ err: error, id: o.id }, "limit: continue message could not be sent");
      }
      if (!ok) continue;
      b.gonderim = { zaman: nowIso, record: b.record };
      b.deneme += 1;
      sent.push(o.id);
      names.push(o.ad);
    }
    let lastContinue = old?.sonDevam;
    if (sent.length) {
      lastContinue = { zaman: nowIso, oturumlar: names };
      this.d.log.info({ oturumlar: sent }, "limit: continue message sent");
      if (!summaryGiven) {
        try {
          this.d.notify(summaryText(names));
        } catch (error) {
          this.d.log.warn({ err: error }, "limit: summary could not be sent to the coordinator");
        }
      }
    }

    const body = JSON.stringify({ bekleyenler: pending, sonDevam: lastContinue });
    if (body !== this.lastWritten || !old) {
      if (pending.length || lastContinue || old)
        writeLimit(this.d.dosya, {
          surum: 1,
          guncellendi: nowIso,
          bekleyenler: pending,
          ...(lastContinue ? { sonDevam: lastContinue } : {}),
        });
      this.lastWritten = body;
    }
    return sent;
  }
}

// --- ekip durum ---

const hour = (ms: number) =>
  new Date(ms).toLocaleString("en-GB", {
    timeZone: DEFAULT_TIMEZONE,
    dateStyle: "short",
    timeStyle: "short",
  });

/** `ekip durum` bölümü (saf); bekleyen yoksa ve son devam bir günden eskiyse null. */
export function limitText(d: LimitFile | null, now = Date.now()): string | null {
  if (!d) return null;
  const lines: string[] = [];
  if (d.bekleyenler.length) {
    lines.push("Sessions waiting on the limit:");
    for (const b of d.bekleyenler) {
      const sif = b.sifirlanma ? `resets ${hour(Date.parse(b.sifirlanma))}` : "reset time unknown";
      const next = nextAttempt(b);
      const status = b.gonderim
        ? `continue message sent ${hour(Date.parse(b.gonderim.zaman))}, still at the limit (attempt ${b.deneme}) · next ${hour(next)}`
        : `continue message ${next <= now ? "queued (session busy)" : hour(next)}`;
      lines.push(`- ${b.ad} (@${b.id}): ${sif} · ${status}`);
    }
  }
  if (d.sonDevam && now - Date.parse(d.sonDevam.zaman) < 86_400_000)
    lines.push(
      `Last limit resume: ${hour(Date.parse(d.sonDevam.zaman))} · ${d.sonDevam.oturumlar.join(", ")}`,
    );
  return lines.length ? lines.join("\n") : null;
}

// --- Ekip oturumları ---

export interface TeamSessionSources {
  /** Oturum kaydı (oturumlar.json): anahtar → Claude Code oturum kimliği. */
  oturumlar: () => Record<string, string>;
  /** Oturum kimliği → konuşma kaydı yolu (anahtar başına önbellekli bulucu). */
  recordPath: (id: string, sid: string) => string | null;
  /** Çalışan terminalleri (koordinatör hariç). Kapalı terminale mesaj gitmez. */
  members: () => { id: string; open: boolean; busy: boolean }[];
  sendToMember: (id: string, text: string) => boolean;
  /** Koordinatör oturumu (anahtar "koordinator" ya da "koordinator@<slug>"); yoksa null. */
  coordinator: (key: string) => { busy: boolean; notify: (text: string) => boolean } | null;
  name: (id: string) => string;
}

const COORDINATOR_KEY = /^koordinator(@.+)?$/;

/** Bekçinin izlediği oturumlar: açık çalışan terminalleri ve kayıtlı koordinatör oturumları. */
export function teamLimitSessions(k: TeamSessionSources): LimitSession[] {
  const record = k.oturumlar();
  const out: LimitSession[] = [];
  for (const u of k.members()) {
    if (!u.open || COORDINATOR_KEY.test(u.id)) continue;
    const sid = record[u.id] ?? null;
    out.push({
      id: u.id,
      ad: k.name(u.id),
      sid,
      dosya: sid ? k.recordPath(u.id, sid) : null,
      busy: u.busy,
      gonder: (text) => k.sendToMember(u.id, text),
    });
  }
  for (const [key, sid] of Object.entries(record)) {
    if (!COORDINATOR_KEY.test(key)) continue;
    const o = k.coordinator(key);
    if (!o) continue;
    out.push({
      id: key,
      ad: k.name(key),
      sid,
      dosya: k.recordPath(key, sid),
      busy: o.busy,
      // Koordinatöre sistem bildirimi yolu: "[System]" öneki bildirim başlığında zaten var.
      // eski kayıtlar/oturumlar Türkçe `[Sistem]` işareti gönderebilir
      gonder: (text) => o.notify(text.replace(/^\[(?:System|Sistem)\]\s*/, "")),
      summaryTakes: key === "koordinator",
    });
  }
  return out;
}
