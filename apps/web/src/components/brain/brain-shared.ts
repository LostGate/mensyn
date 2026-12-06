// Beyin sayfasının istemci yardımcıları (saf): kategori sırası, [[not]] çözümü, API çağrıları.
import type {
  BrainCategory,
  BrainFile,
  BrainFileEntry,
  HistoryEntry,
  SearchHit,
  WriteResult,
} from "@workspace/shared/brain-files";

export const CATEGORY_ORDER: BrainCategory[] = [
  "identity",
  "rules",
  "playbooks",
  "lessons",
  "projects",
  "references",
  "sources",
  "general",
];

/**
 * Ağaçta gösterilecek kısa ad: kardeşlerin ortak öneki ("Work type: ") ve sondaki açıklama parantezi atılır.
 * Tam başlık ipucunda kalır.
 */
export function shortTitles(files: { id: string; title: string }[]): Map<string, string> {
  const out = new Map<string, string>();
  const prefix = (() => {
    if (files.length < 3) return "";
    const m = /^(.{2,40}?:\s+)/.exec(files[0]!.title);
    return m && files.every((f) => f.title.startsWith(m[1]!)) ? m[1]! : "";
  })();
  for (const f of files) {
    let t = f.title.slice(prefix.length);
    const cut = t.replace(/\s*\([^()]*\)?\s*$/, "");
    if (cut.length >= 2) t = cut;
    out.set(f.id, t || f.title);
  }
  return out;
}

const stem = (s: string) => s.replace(/\.(md|txt|json)$/i, "").toLowerCase();

/**
 * `[[ad]]` ve göreli bağlantı çözücü: tam kimlik, `.md`'siz kimlik, kimliğin sonu (ör. `robot-projesi/decisions`),
 * dosya adı ya da başlık. Göreli yol (`../x.md`) açık dosyanın klasörüne göre çözülür. Birden çok eşleşme varsa
 * açık dosyaya en yakın klasördeki seçilir.
 */
export function makeResolver(files: BrainFileEntry[], currentId: string | null) {
  const dir = currentId ? currentId.split("/").slice(0, -1) : [];
  return (target: string): string | null => {
    const raw = target.trim().replace(/^\.\//, "");
    if (!raw || /^[a-z]+:/i.test(raw)) return null;
    // Göreli yol.
    if (raw.includes("/") || /\.(md|txt|json)$/i.test(raw)) {
      const parts = [...dir];
      for (const p of raw.split("/")) {
        if (p === "..") parts.pop();
        else if (p && p !== ".") parts.push(p);
      }
      const rel = parts.join("/").toLowerCase();
      const hit = files.find((f) => f.id.toLowerCase() === rel || stem(f.id) === stem(rel));
      if (hit) return hit.id;
    }
    const key = stem(raw);
    const cands = files.filter(
      (f) =>
        stem(f.id) === key ||
        stem(f.id).endsWith(`/${key}`) ||
        stem(f.name) === key ||
        f.title.toLowerCase() === key,
    );
    if (!cands.length) return null;
    // Açık dosyaya en çok ortak klasörü olan.
    const score = (f: BrainFileEntry) => {
      const p = f.id.split("/");
      let i = 0;
      while (i < dir.length && p[i] === dir[i]) i++;
      return i;
    };
    return cands.sort((a, b) => score(b) - score(a))[0]!.id;
  };
}

export type ApiResult<T> =
  { ok: true; data: T; etag: string | null } | { ok: false; status: number; data: unknown };

async function call<T>(input: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const r = await fetch(input, { cache: "no-store", ...init });
    const data = (await r.json().catch(() => null)) as unknown;
    if (!r.ok) return { ok: false, status: r.status, data };
    return { ok: true, data: data as T, etag: r.headers.get("etag") };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

const q = (id: string) => `id=${encodeURIComponent(id)}`;

export const brainApi = {
  tree: () => call<{ files: BrainFileEntry[] }>("/api/brain"),
  file: (id: string) => call<BrainFile>(`/api/brain/file?${q(id)}`),
  save: (id: string, markdown: string, version: string, note: string) =>
    call<Extract<WriteResult, { ok: true }>>(`/api/brain/file?${q(id)}`, {
      method: "PUT",
      headers: { "content-type": "application/json", "if-match": `"${version}"` },
      body: JSON.stringify({ markdown, note }),
    }),
  history: (id: string) => call<{ entries: HistoryEntry[] }>(`/api/brain/history?${q(id)}`),
  at: (id: string, rev: string) =>
    call<{ markdown: string }>(`/api/brain/history?${q(id)}&rev=${encodeURIComponent(rev)}`),
  revert: (id: string, rev: string, version: string) =>
    call<Extract<WriteResult, { ok: true }>>(`/api/brain/revert?${q(id)}`, {
      method: "POST",
      headers: { "content-type": "application/json", "if-match": `"${version}"` },
      body: JSON.stringify({ rev }),
    }),
  search: (query: string, signal?: AbortSignal) =>
    call<{ hits: SearchHit[] }>(
      `/api/brain/search?q=${encodeURIComponent(query)}`,
      signal ? { signal } : {},
    ),
};

/** Geçmiş satırlarını güne göre gruplar (en yeni önce). */
export function groupByDay(
  entries: HistoryEntry[],
  labels: { today: string; yesterday: string },
  locale: string,
  now = new Date(),
): { label: string; items: HistoryEntry[] }[] {
  const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const today = dayKey(now);
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  const yesterday = dayKey(y);
  const groups: { key: string; label: string; items: HistoryEntry[] }[] = [];
  for (const e of entries) {
    const d = new Date(e.date);
    const k = dayKey(d);
    let g = groups.find((x) => x.key === k);
    if (!g) {
      const label =
        k === today
          ? labels.today
          : k === yesterday
            ? labels.yesterday
            : d.toLocaleDateString(locale, {
                day: "numeric",
                month: "long",
                ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
              });
      groups.push((g = { key: k, label, items: [] }));
    }
    g.items.push(e);
  }
  return groups.map(({ label, items }) => ({ label, items }));
}
