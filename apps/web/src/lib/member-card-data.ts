// Ofis üye kartı verisi (sunucu): rolün Claude Code oturum kayıtları (son 8 gün; dosyadaki
// "agentName" ya da veri\ekip\oturumlar.json eşlemesiyle), depoların main reflog'u (birleşmeler ve
// commit sayısı) ve teslim klasörü (rolün yazdığı dosyalar). Kayıtlar artımlı okunur (dosya başına
// kaldığı bayttan), sonuç rol başına 30 sn önbellekte.
import { dataPlaceResolve, stateFile } from "@workspace/shared/yerlesim";
import { createReadStream, readFileSync, readdirSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { deliveryDir, listDeliveriesCached, type Delivery } from "./deliveries";
import { repos, git } from "./scorecard-data";
import { getDeliveryRoots } from "./queries";
import {
  EMPTY_SUMMARY,
  DAY_MS,
  activeDuration,
  dayStart,
  dailyDuration,
  recordSummary,
  mergeSummary,
  timeline,
  type RecordSummary,
  type Event,
} from "./member-card";
import { teamLibText } from "./strings-lib";

export interface MemberDelivery {
  /** Teslimler sayfası anahtarı: `<proje>:<yol>`. */
  anahtar: string;
  dosya: Delivery;
}

export interface MemberCardData {
  rol: string;
  cizelge: (Event & { adet: number })[];
  teslimler: MemberDelivery[];
  sure: { bugun: number; hafta: number; oncekiHafta: number; gunluk: number[] };
  /** Son 7 günde main'e alınan iş ve commit sayısı. */
  tamamlanan: number;
  commit: number;
  /** Oturum kaydı bulundu mu (yoksa kart boş durum gösterir). */
  kayitVar: boolean;
  hesaplandi: string;
}

const WINDOW_MS = 8 * DAY_MS;
const FRESH_MS = 30_000;
const HEAD_READING = 256 * 1024;

interface FileCache {
  ajan: string | null;
  okunan: number;
  artik: string;
  ozet: RecordSummary;
}
const files = new Map<string, FileCache>();
const results = new Map<string, { zaman: number; veri: MemberCardData }>();

function sessionMapping(): Record<string, string> {
  const db = process.env.DB_PATH;
  if (!db) return {};
  try {
    return JSON.parse(
      readFileSync(stateFile(dataPlaceResolve(dirname(db), "ekip"), "oturumlar.json"), "utf8"),
    ) as Record<string, string>;
  } catch {
    return {};
  }
}

/** Dosyanın başından oturum adı ("agentName"). */
async function agentName(f: string): Promise<string | null> {
  const h = await open(f, "r");
  try {
    const buf = Buffer.alloc(HEAD_READING);
    const { bytesRead } = await h.read(buf, 0, HEAD_READING, 0);
    return /"agentName":"([^"]+)"/.exec(buf.subarray(0, bytesRead).toString("utf8"))?.[1] ?? null;
  } finally {
    await h.close();
  }
}

/** Kaldığı bayttan sonrasını okuyup özete ekler. */
async function readIncremental(f: string, o: FileCache, size: number): Promise<void> {
  if (size < o.okunan) {
    o.okunan = 0;
    o.artik = "";
    o.ozet = EMPTY_SUMMARY;
  }
  if (size === o.okunan) return;
  const parts: string[] = [];
  await new Promise<void>((done, fail) => {
    createReadStream(f, { start: o.okunan, end: size - 1, encoding: "utf8" })
      .on("data", (c) => parts.push(String(c)))
      .on("end", () => done())
      .on("error", fail);
  });
  const text = o.artik + parts.join("");
  const lines = text.split("\n");
  o.artik = lines.pop() ?? "";
  o.ozet = mergeSummary(o.ozet, recordSummary(lines));
  o.okunan = size;
}

/** Rolün son 8 gündeki oturum kayıtlarının birleşik özeti. */
async function roleRecords(
  role: string,
  now: number,
): Promise<{ ozet: RecordSummary; var: boolean }> {
  const root = join(homedir(), ".claude", "projects");
  const sid = sessionMapping()[role];
  let summary = EMPTY_SUMMARY;
  let found = false;
  let folders: string[] = [];
  try {
    folders = readdirSync(root);
  } catch {
    return { ozet: summary, var: false };
  }
  for (const d of folders) {
    let names: string[] = [];
    try {
      names = readdirSync(join(root, d)).filter((a) => a.endsWith(".jsonl"));
    } catch {
      continue;
    }
    for (const a of names) {
      const f = join(root, d, a);
      let st;
      try {
        st = statSync(f);
      } catch {
        continue;
      }
      if (now - st.mtimeMs > WINDOW_MS) continue;
      let o = files.get(f);
      if (!o) {
        o = {
          ajan: await agentName(f).catch(() => null),
          okunan: 0,
          artik: "",
          ozet: EMPTY_SUMMARY,
        };
        files.set(f, o);
      }
      const ours = o.ajan === role || (sid !== undefined && a === `${sid}.jsonl`);
      if (!ours) continue;
      found = true;
      await readIncremental(f, o, st.size).catch(() => {});
      summary = mergeSummary(summary, o.ozet);
    }
  }
  return { ozet: summary, var: found };
}

interface Merge {
  rol: string;
  konu: string;
  zaman: number;
  commit: number;
}

const MERGE = /^merge ([a-z0-9][a-z0-9-]*)\/([^\s:]+): Fast-forward/i;

/** Depoların main reflog'undan rolün birleşmeleri; her birinin getirdiği commit sayısıyla. */
async function merges(role: string, start: number): Promise<Merge[]> {
  const out: Merge[] = [];
  for (const d of await repos()) {
    const output = await git(d.yol, [
      "reflog",
      "show",
      "main",
      "--date=iso-strict",
      "--format=%H%x09%gd%x09%gs",
    ]);
    const lines = output
      .split(/\r?\n/)
      .filter(Boolean)
      .map((s) => s.split("\t"));
    await Promise.all(
      lines.map(async ([sha, ref, topic], i) => {
        const m = MERGE.exec(topic ?? "");
        const time = Date.parse(/@\{([^}]+)\}/.exec(ref ?? "")?.[1] ?? "");
        if (!m || m[1] !== role || Number.isNaN(time) || time < start) return;
        const previous = lines[i + 1]?.[0];
        const number = previous
          ? Number((await git(d.yol, ["rev-list", "--count", `${previous}..${sha}`])).trim()) || 0
          : 0;
        out.push({ rol: role, konu: m[2]!, zaman: time, commit: number });
      }),
    );
  }
  return out.sort((a, b) => b.zaman - a.zaman);
}

const norm = (p: string) => resolve(p).replace(/\\/g, "/").toLowerCase();

/** Rolün yazdığı dosyalardan teslim klasöründe olanlar (en yeni 6). */
function roleDeliveries(writtenFiles: string[]): MemberDelivery[] {
  if (!writtenFiles.length) return [];
  const written = new Set(writtenFiles.map(norm));
  const roots = getDeliveryRoots();
  const root = new Map(roots.map((r) => [r.key, deliveryDir(r)]));
  return listDeliveriesCached(roots)
    .filter((f) => {
      const k = root.get(f.project);
      return k ? written.has(norm(join(k, ...f.path.split("/")))) : false;
    })
    .sort((a, b) => Date.parse(b.modifiedAt) - Date.parse(a.modifiedAt))
    .slice(0, 6)
    .map((file) => ({ anahtar: `${file.project}:${file.path}`, dosya: file }));
}

export async function memberCardData(role: string, now = Date.now()): Promise<MemberCardData> {
  const cache = results.get(role);
  if (cache && now - cache.zaman < FRESH_MS) return cache.veri;
  const weekStart = dayStart(now) - 6 * DAY_MS;
  const [record, one] = await Promise.all([
    roleRecords(role, now),
    merges(role, weekStart).catch(() => [] as Merge[]),
  ]);
  const { ozet: summary } = record;
  const deliveryEvents: Event[] = one.map((b) => ({
    tur: "teslim",
    metin: teamLibText.mainReceived(b.konu),
    zaman: b.zaman,
  }));
  const data: MemberCardData = {
    rol: role,
    cizelge: timeline([...summary.olaylar, ...deliveryEvents], 8),
    teslimler: roleDeliveries(summary.yazilanlar),
    sure: {
      bugun: activeDuration(summary.zamanlar, dayStart(now), now + 1),
      hafta: activeDuration(summary.zamanlar, weekStart, now + 1),
      oncekiHafta: activeDuration(summary.zamanlar, weekStart - 7 * DAY_MS, weekStart),
      gunluk: dailyDuration(summary.zamanlar, now, 7),
    },
    tamamlanan: one.length,
    commit: one.reduce((t, b) => t + b.commit, 0),
    kayitVar: record.var,
    hesaplandi: new Date(now).toISOString(),
  };
  results.set(role, { zaman: now, veri: data });
  return data;
}
