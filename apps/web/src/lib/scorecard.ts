// İş karnesi (saf hesaplama): `calisma teslim` birleştirmelerinden rol başına son 7 gün.
// Kaynak: depoların main reflog'u ("merge <rol>/<konu>: Fast-forward"), dal reflog'u (açılış anı)
// ve rollerin Claude Code oturum kayıtları (kullanım). Ölçülemeyen değer null kalır; arayüz bunu söyler.
import { OLD_ROLES, roleIdentity } from "@workspace/shared";

export interface Delivery {
  depo: string;
  dal: string;
  /** Yeni rol kimliği (eski uzman dal adları, ör. "yazilim2/…", rolKimligi ile çalışana çevrilir). */
  rol: string;
  konu: string;
  /** main'e birleştiği an (ms). */
  zaman: number;
}

export interface ScorecardRow {
  rol: string;
  /** Pencerede ilk kez teslim edilen iş (dal) sayısı. */
  tamamlanan: number;
  /** Dal açılışından ilk teslime ortalama süre (ms); açılışı bilinen iş yoksa null. */
  ortalamaSureMs: number | null;
  /** Süresi ölçülebilen iş sayısı. */
  sureOlculen: number;
  /** Yeniden teslim edilmeyen işlerin oranı (0–1); iş yoksa null. */
  ilkSeferdeKabul: number | null;
  /** Aynı dalın sonradan yeniden teslim sayısı. */
  duzeltme: number;
  /** İş başına ortalama token (önbellek okumaları hariç); ölçülemediyse null. */
  isBasinaToken: number | null;
  kullanimOlculen: number;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

const MERGE = /^merge ([a-z0-9][a-z0-9-]*)\/([^\s:]+): Fast-forward/i;

/** `git reflog show main --date=iso-strict --format=%gd%x09%gs` çıktısından teslimler. */
export function resolveMainReflog(repo: string, output: string): Delivery[] {
  const out: Delivery[] = [];
  for (const line of output.split(/\r?\n/)) {
    const [ref, topic] = line.split("\t");
    const time = /@\{([^}]+)\}/.exec(ref ?? "")?.[1];
    const m = MERGE.exec(topic ?? "");
    if (!m || !time) continue;
    const t = Date.parse(time);
    if (Number.isNaN(t)) continue;
    out.push({
      depo: repo,
      dal: `${m[1]}/${m[2]}`,
      rol: roleIdentity(m[1]!.toLowerCase()),
      konu: m[2]!,
      zaman: t,
    });
  }
  return out;
}

/** Dal reflog'undan açılış anı ("branch: Created from ..."); yoksa ilk kayıt. */
export function resolveBranchOpening(output: string): number | null {
  const lines = output.split(/\r?\n/).filter(Boolean);
  const opening = lines.find((s) => /\tbranch: Created from/.test(s)) ?? lines.at(-1);
  const time = /@\{([^}]+)\}/.exec(opening ?? "")?.[1];
  const t = time ? Date.parse(time) : NaN;
  return Number.isNaN(t) ? null : t;
}

/**
 * Claude Code oturum kaydından (JSONL) [bas, bit] aralığındaki token kullanımı. Aynı mesaj her içerik
 * parçasında tekrar yazıldığı için mesaj kimliğine göre bir kez sayılır. Önbellek okumaları hariç.
 */
export function sessionUsage(jsonl: string, start: number, bit: number): number {
  const seen = new Set<string>();
  let total = 0;
  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.includes('"usage"')) continue;
    let e: {
      type?: string;
      timestamp?: string;
      message?: {
        id?: string;
        usage?: {
          input_tokens?: number;
          output_tokens?: number;
          cache_creation_input_tokens?: number;
        };
      };
    };
    try {
      e = JSON.parse(line) as typeof e;
    } catch {
      continue;
    }
    const u = e.message?.usage;
    const t = e.timestamp ? Date.parse(e.timestamp) : NaN;
    if (e.type !== "assistant" || !u || Number.isNaN(t) || t < start || t > bit) continue;
    const id = e.message?.id;
    if (id) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    total += (u.input_tokens ?? 0) + (u.output_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  }
  return total;
}

/** Aynı git deposunu (ortak .git klasörü aynı) bir kez tutar; ilk görülen adla. */
export function singleRepos<T extends { yol: string }>(
  list: T[],
  commonGit: (path: string) => string,
): T[] {
  const seen = new Set<string>();
  return list.filter((d) => {
    const k = (commonGit(d.yol) || d.yol).replace(/\\/g, "/").toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Sohbette düzeltme isteği sayılan ifadeler (Direktör mesajı). */
export const CORRECTION =
  /(düzelt|olmamış|olmadı|yanlış|bozuk|çalışmıyor|kırıldı|geri al|eskisi gibi|beğenmedim|(hâlâ|hala|yine)\s+(\S+\s+)?(yarım|aynı|bozuk|olmuyor|gelmiyor|açık|kapanmıyor|görünmüyor)|(yarım|aynı|bozuk)\s+(hâlâ|hala|yine))/i;
export const CORRECTION_WINDOW_MS = 3 * 60 * 60 * 1000;

/**
 * Sohbetteki düzeltme isteklerini teslimlere bağlar (tahmini): mesajdan önceki 3 saat içindeki en son
 * teslim; mesaj bir rolü anıyorsa (ör. "@calisan2", "calisan2"; eski ad "@yazilim2" de olur) o rolün son
 * teslimi. Anahtar: depo+dal.
 */
export function chatCorrections(
  messages: { zaman: number; metin: string }[],
  deliveries: Delivery[],
  roles: readonly string[],
): Map<string, number> {
  const out = new Map<string, number>();
  const ordered = [...deliveries].sort((a, b) => b.zaman - a.zaman);
  // [anılan ad, rol]: rolün kendi kimliği ve ona çevrilen eski uzman adları.
  const names: [string, string][] = [
    ...roles.map((r): [string, string] => [r, r]),
    ...Object.entries(OLD_ROLES).filter(([, newValue]) => roles.includes(newValue)),
  ];
  for (const m of messages) {
    if (!CORRECTION.test(m.metin)) continue;
    const mentioned = names
      .filter(([name]) => new RegExp(`(^|[^a-z0-9])@?${name}(?![a-z0-9])`, "i").test(m.metin))
      .sort((a, b) => b[0].length - a[0].length)[0]?.[1];
    const target = ordered.find(
      (t) =>
        t.zaman <= m.zaman &&
        m.zaman - t.zaman <= CORRECTION_WINDOW_MS &&
        (!mentioned || t.rol === mentioned),
    );
    if (!target) continue;
    const k = `${target.depo}\t${target.dal}`;
    out.set(k, (out.get(k) ?? 0) + 1);
  }
  return out;
}

export function computeScorecard(g: {
  roller: readonly string[];
  teslimler: Delivery[];
  /** depo + "\t" + dal → açılış (ms) */
  acilis: Map<string, number>;
  /** (rol, başlangıç, bitiş) → token; ölçülemezse null */
  kullanim?: (role: string, start: number, bit: number) => number | null;
  /** depo + "	" + dal → sohbetten gelen (tahmini) düzeltme isteği sayısı */
  sohbetDuzeltme?: Map<string, number>;
  simdi: number;
  gun?: number;
}): ScorecardRow[] {
  const start = g.simdi - (g.gun ?? 7) * DAY_MS;
  const branches = new Map<string, Delivery[]>();
  for (const t of g.teslimler) {
    const k = `${t.depo}\t${t.dal}`;
    branches.set(k, [...(branches.get(k) ?? []), t]);
  }
  return g.roller.map((role) => {
    let completed = 0;
    let correction = 0;
    let singleTime = 0;
    const durations: number[] = [];
    const tokens: number[] = [];
    for (const [k, list] of branches) {
      if (list[0]!.rol !== role) continue;
      const ordered = [...list].sort((a, b) => a.zaman - b.zaman);
      const first = ordered[0]!;
      const last = ordered.at(-1)!;
      // İş, ilk teslimi pencereye düşüyorsa sayılır; düzeltmeler pencere içindekilerdir.
      correction += ordered.filter((t, i) => i > 0 && t.zaman >= start).length;
      if (first.zaman < start) continue;
      const chat = g.sohbetDuzeltme?.get(k) ?? 0;
      correction += chat;
      completed++;
      if (ordered.length === 1 && chat === 0) singleTime++;
      const opening = g.acilis.get(k);
      if (opening !== undefined && opening <= first.zaman) {
        durations.push(first.zaman - opening);
        const tok = g.kullanim?.(role, opening, last.zaman) ?? null;
        if (tok !== null && tok > 0) tokens.push(tok);
      }
    }
    const ort = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : null);
    return {
      rol: role,
      tamamlanan: completed,
      ortalamaSureMs: ort(durations),
      sureOlculen: durations.length,
      ilkSeferdeKabul: completed ? singleTime / completed : null,
      duzeltme: correction,
      isBasinaToken: ort(tokens),
      kullanimOlculen: tokens.length,
    };
  });
}
