// Claude Code olay kancası (2026-10-22): SubagentStart / SubagentStop / SessionStart olaylarını rolün
// `<stateDir>/<rol>.olaylar.ndjson` dosyasına tek satır yazar. Kart yardımcı ajan sayısını ve
// "terminal yenileniyor" bitişini buradan anında görür; konuşma kaydı (transcript) ana oturum
// meşgulken bitiş bildirimini 10+ sn geç yazabiliyor (ölçüm: veri\gecici\durum-gosterge).
// Ölçüldü: SubagentStart, Agent çağrısından ~0,25 sn; SubagentStop, alt ajanın son kaydından ~0,2 sn sonra.
import { closeSync, openSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { stateFile } from "@workspace/shared/yerlesim";

/**
 * Kanca betiği: girdi stdin'den JSON; çıktı yazılmaz, hata yutulur (oturumu bozmasın). Yeni oturum
 * (startup, clear, resume) dosyayı baştan yazar: eski oturumun ajanları artık yok, dosya büyümez.
 */
export const EVENT_HOOK = `import { appendFileSync, writeFileSync } from "node:fs";
const [dosya] = process.argv.slice(2);
try {
  let girdi = "";
  for await (const parca of process.stdin) girdi += parca;
  const j = JSON.parse(girdi);
  const o = { o: j.hook_event_name, sid: j.session_id, ts: Date.now() };
  if (j.agent_id) o.id = j.agent_id;
  if (j.source) o.kaynak = j.source;
  const satir = JSON.stringify(o) + "\\n";
  if (o.o === "SessionStart" && o.kaynak !== "compact") writeFileSync(dosya, satir);
  else appendFileSync(dosya, satir);
} catch {}
`;

export const EVENT_HOOK_FILE = "event-hook.mjs";
/** Eski kanca adı: açık terminallerin ayarı hâlâ bunu çağırır; içinde yeni dosyaya yönlendirme var. */
export const OLD_EVENT_HOOK_FILE = "olay-kancasi.mjs";

export const eventFile = (stateDir: string, roleId: string): string =>
  stateFile(stateDir, `${roleId}.olaylar.ndjson`);

/** Kanca komutu; yollar `/` ile (kanca kabuğu ters bölüyü kaçış sayabilir). */
export function eventHookCommand(stateDir: string, roleId: string): string {
  const path = (p: string) => `"${p.replace(/\\/g, "/")}"`;
  return [
    path(process.execPath),
    path(join(stateDir, EVENT_HOOK_FILE)),
    path(eventFile(stateDir, roleId)),
  ].join(" ");
}

/** Ayar dosyasına eklenen kancalar (SessionStart'ta oturum kancasıyla birlikte çalışır). */
export function eventHooks(stateDir: string, roleId: string): Record<string, unknown[]> {
  const hook = { hooks: [{ type: "command", command: eventHookCommand(stateDir, roleId) }] };
  return { SubagentStart: [hook], SubagentStop: [hook], SessionStart: [hook] };
}

/** Bitiş olayı gelmeyen ajan bu süreden sonra bayat sayılır (kesilmiş oturum). */
export const AGENT_STALE_MS = 3 * 60 * 60_000;

export interface EventSummary {
  /** Kanca dosyası var mı (kanca kurulu ve en az bir kez çalıştı). */
  var: boolean;
  /** Son SessionStart (ms) ve oturum kimliği. */
  session: { sid: string; ts: number } | null;
  /** Oturum kimliği → açık ajanlar (kimlik → başlangıç ms). */
  open: Map<string, Map<string, number>>;
  /** Bitiş olayı gelmiş ajan kimlikleri (bütün oturumlar). */
  biten: Set<string>;
}

interface Line {
  o?: string;
  sid?: string;
  id?: string;
  ts?: number;
}

/** Dosya başından karşılaştırılan bayt (ilk satır: SessionStart, oturum kimliği ve zaman). */
const HEAD_BYTE = 96;

/** Dosyayı artımlı okur: yalnız yeni eklenen satırlar işlenir; dosya baştan yazıldıysa sıfırlanır. */
export class EventRecord {
  private location = 0;
  private now = "";
  /** Dosyanın ilk baytları ve son değişme zamanı: baştan yazılınca (boyut aynı kalsa da) anlaşılır. */
  private head = "";
  private mtime = 0;
  private summary: EventSummary = EventRecord.bos();

  constructor(private readonly path: string) {}

  private static bos(): EventSummary {
    return { var: false, session: null, open: new Map(), biten: new Set() };
  }

  oku(): EventSummary {
    let st;
    try {
      st = statSync(this.path);
    } catch {
      this.sifirla();
      return this.summary;
    }
    this.summary.var = true;
    if (st.size === this.location && st.mtimeMs === this.mtime) return this.summary;
    const fd = openSync(this.path, "r");
    try {
      // Yeni oturum dosyayı baştan yazar: boyut küçülmese de ilk satır değişir.
      const head = Buffer.alloc(Math.min(HEAD_BYTE, st.size));
      readSync(fd, head, 0, head.length, 0);
      const signature = head.toString("utf8");
      if (st.size < this.location || !signature.startsWith(this.head.slice(0, signature.length))) {
        this.sifirla();
        this.summary.var = true;
      }
      this.head = signature;
      this.mtime = st.mtimeMs;
      if (st.size > this.location) {
        const buf = Buffer.alloc(st.size - this.location);
        readSync(fd, buf, 0, buf.length, this.location);
        this.location = st.size;
        const parts = (this.now + buf.toString("utf8")).split("\n");
        this.now = parts.pop() ?? "";
        for (const s of parts) this.process(s);
      }
    } finally {
      closeSync(fd);
    }
    return this.summary;
  }

  private sifirla(): void {
    this.location = 0;
    this.now = "";
    this.head = "";
    this.mtime = 0;
    this.summary = EventRecord.bos();
  }

  private process(s: string): void {
    let g: Line;
    try {
      g = JSON.parse(s) as Line;
    } catch {
      return;
    }
    if (!g.sid || typeof g.ts !== "number") return;
    const z = this.summary;
    if (g.o === "SessionStart") {
      z.session = { sid: g.sid, ts: g.ts };
      return;
    }
    if (!g.id) return;
    if (g.o === "SubagentStart" && !z.biten.has(g.id)) {
      let m = z.open.get(g.sid);
      if (!m) z.open.set(g.sid, (m = new Map()));
      m.set(g.id, g.ts);
    } else if (g.o === "SubagentStop") {
      z.biten.add(g.id);
      z.open.get(g.sid)?.delete(g.id);
    }
  }
}

/**
 * Oturumda çalışan yardımcı ajanlar: kancanın açık ajanları ile konuşma kaydının arka plan
 * ajanlarının birleşimi; iki kaynaktan biri bitti dediyse bitmiştir (hangisi önce haber verirse).
 */
export function openHelpers(
  event: EventSummary | null,
  sid: string | undefined,
  record: { open: string[]; biten: string[] },
  now: number,
): string[] {
  const finished = new Set([...(event?.biten ?? []), ...record.biten]);
  const open = new Set<string>();
  for (const [id, ts] of (sid && event?.open.get(sid)) || [])
    if (now - ts < AGENT_STALE_MS && !finished.has(id)) open.add(id);
  for (const id of record.open) if (!finished.has(id)) open.add(id);
  return [...open];
}

/** Oturumda çalışan yardımcı ajan sayısı (acikYardimcilar). */
export function helperCount(
  event: EventSummary | null,
  sid: string | undefined,
  record: { open: string[]; biten: string[] },
  now: number,
): number {
  return openHelpers(event, sid, record, now).length;
}

/** Yenilemeden sonra yeni oturum bu süre içinde açılmazsa "yenileniyor" bırakılır. */
export const REFRESH_MAX_MS = 30_000;
/** Kanca yoksa (eski ayarla açılmış terminal) yenileme bu süre gösterilir. */
export const REFRESH_HOOKLESS_MS = 6_000;

/**
 * Terminal yenileniyor mu: son yenilemeden (Yeni konuşma, sıfırlama, günlük yenileme) sonra yeni
 * oturumun SessionStart'ı henüz gelmedi. Kanca yoksa kısa sabit süre.
 */
export function isRefreshing(
  refresh: { time: number } | undefined,
  event: EventSummary | null,
  now: number,
): boolean {
  if (!refresh) return false;
  const elapsed = now - refresh.time;
  if (elapsed < 0 || elapsed > REFRESH_MAX_MS) return false;
  if (!event?.var) return elapsed < REFRESH_HOOKLESS_MS;
  return !event.session || event.session.ts < refresh.time;
}

/**
 * Rolün kanca + kayıt birleşik durumu: çalışan yardımcı sayısı, ayrıca sayılan Fable yardımcıları
 * (yardimci-modeli.ts; normal sayıya girmez) ve yenileniyor mu.
 */
export function hookStatus(
  event: EventSummary | null,
  sid: string | undefined,
  summary: {
    arkaPlan: { id: string; kind: string; time: string }[];
    finishedTasks: string[];
  } | null,
  refresh: { time: number } | undefined,
  now: number,
  isFable: (id: string) => boolean = () => false,
): { helpers: number; fableHelpers: number; yenileniyor: boolean } {
  const open = (summary?.arkaPlan ?? [])
    .filter((i) => i.kind === "ajan" && now - Date.parse(i.time) < AGENT_STALE_MS)
    .map((i) => i.id);
  const agents = openHelpers(event, sid, { open: open, biten: summary?.finishedTasks ?? [] }, now);
  const fableHelpers = agents.filter(isFable).length;
  return {
    helpers: agents.length - fableHelpers,
    fableHelpers: fableHelpers,
    yenileniyor: isRefreshing(refresh, event, now),
  };
}
