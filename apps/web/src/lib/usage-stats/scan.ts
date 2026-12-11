// Rol başına token (saf hesaplama): Claude Code oturum kayıtlarının (~/.claude/projects/**.jsonl)
// asistan satırlarındaki message.usage dakikalık kovalara toplanır; pencere özeti kovalardan çıkar.
// Rol eşlemesi oturum dosyasındaki `agent-name` kaydından (`claude --name`) gelir: terminal ekibi
// her oturumu rol adıyla açar, /clear ve --resume sonrası da ad aynı kalır (oturumlar.json yalnız
// son oturumu tuttuğu için geçmişi eşleyemez). Yardımcı ajan dosyaları (<oturum>/subagents/*.jsonl)
// sahibinin rolüne yazılır.
import { roleIdentity } from "@workspace/shared";

/** [giriş, önbellek yazma, önbellek okuma, çıkış] */
export type Bucket = [number, number, number, number];

export interface FileState {
  boyut: number;
  mtime: number;
  /** Okunan son tam satırın bittiği bayt. */
  ofset: number;
  /** Oturumun `agent-name` kaydı (son görülen). Yardımcı ajan dosyasında null; sahibi `ebeveyn`. */
  ad: string | null;
  /** İlk satırlardaki `entrypoint` (cli, sdk-ts, claude-desktop…). */
  giris: string | null;
  /** Yardımcı ajan dosyasıysa sahibinin oturum dosyası (anahtar). */
  ebeveyn: string | null;
  /** Aynı mesajın tekrarlanan satırlarını elemek için son mesaj kimlikleri. */
  sonIdler: string[];
  /** `${dakika}|${model}` → kova. */
  kovalar: Record<string, Bucket>;
  /** `${gün}|${model}` → kova (yerel gün, YYYY-AA-GG). Dakikalık kovalar budanır, bunlar budanmaz. */
  gunler: Record<string, Bucket>;
}

const LAST_ID_COUNT = 64;

export function newState(parent: string | null = null): FileState {
  return {
    boyut: 0,
    mtime: 0,
    ofset: 0,
    ad: null,
    giris: null,
    ebeveyn: parent,
    sonIdler: [],
    kovalar: {},
    gunler: {},
  };
}

/** Yerel saat dilimine göre gün anahtarı (YYYY-AA-GG). */
export function dayKey(ms: number): string {
  const t = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}`;
}

function addBucket(target: Record<string, Bucket>, key: string, bucket: Bucket): void {
  const existing = target[key];
  if (existing) for (let i = 0; i < 4; i++) existing[i]! += bucket[i]!;
  else target[key] = [...bucket];
}

/** Tek satırı duruma işler (satır tam olmalı). Asistan satırı dışındakiler ucuz ön elemeyle geçilir. */
export function processLine(d: FileState, line: string): void {
  if (line.startsWith('{"type":"agent-name"')) {
    try {
      const name = (JSON.parse(line) as { agentName?: unknown }).agentName;
      if (typeof name === "string" && name) d.ad = name;
    } catch {
      // bozuk satır yok sayılır
    }
    return;
  }
  if (d.giris === null) {
    const m = /"entrypoint":"([^"]+)"/.exec(line.slice(0, 2000));
    if (m) d.giris = m[1]!;
  }
  if (!line.includes('"type":"assistant"') || !line.includes('"usage"')) return;
  let k: {
    type?: string;
    timestamp?: string;
    requestId?: string;
    message?: {
      id?: string;
      model?: string;
      usage?: Record<string, unknown>;
    };
  };
  try {
    k = JSON.parse(line);
  } catch {
    return;
  }
  if (k.type !== "assistant" || !k.message?.usage || !k.timestamp) return;
  const id = k.message.id ?? k.requestId;
  if (id) {
    if (d.sonIdler.includes(id)) return;
    d.sonIdler.push(id);
    if (d.sonIdler.length > LAST_ID_COUNT) d.sonIdler.shift();
  }
  const u = k.message.usage;
  const number = (v: unknown) => (typeof v === "number" && v > 0 ? v : 0);
  const bucket: Bucket = [
    number(u.input_tokens),
    number(u.cache_creation_input_tokens),
    number(u.cache_read_input_tokens),
    number(u.output_tokens),
  ];
  if (bucket.every((x) => x === 0)) return;
  const time = Date.parse(k.timestamp);
  if (!Number.isFinite(time)) return;
  const model = k.message.model && k.message.model !== "<synthetic>" ? k.message.model : "?";
  addBucket(d.kovalar, `${Math.floor(time / 60_000)}|${model}`, bucket);
  // Eski önbellekten gelen durumda alan yoksa kurulur.
  addBucket((d.gunler ??= {}), `${dayKey(time)}|${model}`, bucket);
}

/** Belirli dakikadan eski kovaları atar (önbellek 30 günü aşmasın). */
export function oldBucketsDrop(d: FileState, oldestMinute: number): void {
  for (const a of Object.keys(d.kovalar)) {
    if (Number(a.slice(0, a.indexOf("|"))) < oldestMinute) delete d.kovalar[a];
  }
}

export type RoleGroup = "calisan" | "koordinator" | "arka-plan" | "elle";

/**
 * Oturum adı + giriş noktası + proje klasöründen rol. Ekip oturumları adlıdır (calisan1–6,
 * koordinator, koordinator-<proje>). Adsız SDK çağrıları arka plandadır: örneğin bir video hattı
 * (veri\gecici\tiktok, gunluk-3b-hat klasörleri), deneme yığınları (`deneme-` öneki) ve geri
 * kalanı sistem çağrıları (koordinatörün kendi işleri). Diğer adsız/başlıklı oturumlar elle açılmıştır.
 */
export function roleClass(
  name: string | null,
  entry: string | null,
  folder = "",
): { id: string; grup: RoleGroup } {
  const identity = name ? roleIdentity(name) : null;
  if (identity && /^calisan\d+$/.test(identity)) return { id: identity, grup: "calisan" };
  if (identity && /^koordinator(-.+)?$/.test(identity))
    return { id: identity, grup: "koordinator" };
  if (identity?.startsWith("deneme-")) return { id: "deneme", grup: "arka-plan" };
  if (!identity && entry?.startsWith("sdk")) {
    if (/tiktok|gunluk-3b-hat/i.test(folder)) return { id: "video-hatti", grup: "arka-plan" };
    return { id: "sistem", grup: "arka-plan" };
  }
  return { id: "elle", grup: "elle" };
}

export interface RoleUsage {
  id: string;
  grup: RoleGroup;
  giris: number;
  yazma: number;
  okuma: number;
  cikis: number;
  /** Önbellek okuma hariç toplam (giriş + önbellek yazma + çıkış). */
  toplam: number;
  /** `toplam`ın yardımcı ajanlardan gelen kısmı. */
  yardimci: number;
  /** Rolün kendi oturumlarında modele göre önbellek hariç token (çoktan aza; yardımcı ajanlar hariç). */
  modeller: { model: string; toplam: number }[];
}

export interface WindowSummary {
  baslangic: number;
  satirlar: RoleUsage[];
  toplam: number;
}

/** Dosya durumlarından [baslangic, bitis) penceresinin rol başına özeti. */
export function windowSummary(
  files: ReadonlyMap<string, FileState>,
  start: number,
  end = Infinity,
): WindowSummary {
  const first = Math.floor(start / 60_000);
  const last = end === Infinity ? Infinity : Math.floor(end / 60_000);
  const roles = new Map<string, RoleUsage & { _m: Map<string, number> }>();
  for (const [path, d] of files) {
    const owner = d.ebeveyn ? files.get(d.ebeveyn) : d;
    const { id, grup: group } = roleClass(
      owner?.ad ?? null,
      owner?.giris ?? d.giris,
      projectFolder(path),
    );
    for (const [key, k] of Object.entries(d.kovalar)) {
      const separator = key.indexOf("|");
      const minute = Number(key.slice(0, separator));
      if (minute < first || minute >= last) continue;
      let r = roles.get(id);
      if (!r) {
        r = {
          id,
          grup: group,
          giris: 0,
          yazma: 0,
          okuma: 0,
          cikis: 0,
          toplam: 0,
          yardimci: 0,
          modeller: [],
          _m: new Map(),
        };
        roles.set(id, r);
      }
      const t = k[0] + k[1] + k[3];
      r.giris += k[0];
      r.yazma += k[1];
      r.okuma += k[2];
      r.cikis += k[3];
      r.toplam += t;
      if (d.ebeveyn) r.yardimci += t;
      if (!d.ebeveyn) {
        const model = key.slice(separator + 1);
        r._m.set(model, (r._m.get(model) ?? 0) + t);
      }
    }
  }
  const lines = [...roles.values()].map(({ _m, ...r }) => ({
    ...r,
    modeller: [..._m]
      .map(([model, total]) => ({ model, toplam: total }))
      .sort((a, b) => b.toplam - a.toplam),
  }));
  lines.sort((a, b) => b.toplam - a.toplam);
  return { baslangic: start, satirlar: lines, toplam: lines.reduce((s, r) => s + r.toplam, 0) };
}

/** Oturum dosyasının ~/.claude/projects altındaki klasör adı (cwd'nin kodlanmış hâli). */
export function projectFolder(path: string): string {
  const parts = path.split(/[\\/]/);
  const i = parts.lastIndexOf("projects");
  return i >= 0 ? (parts[i + 1] ?? "") : "";
}
