// Beyin ağı (2026-10-20): beyindeki notlar arasındaki [[ad]] bağlantıları. Salt okunur; her çağrı diski tarar.
// Düğümler: kimlik\*.md, kurallar\**\*.md, dersler\*.md, projeler\<ad>\kararlar.md, referanslar\**\NEDEN.md
// (son ikisi beyindeki junction'lar üzerinden). `[[ad]]` hedefi: not kimliği (beyne göre yol, .md'siz),
// dosya adı ya da frontmatter `name`; kararlar için `<proje>/kararlar`, referans için `<alan>/<konu>`.
// Birden çok notla eşleşen ad belirsizdir ve kopuk sayılır. Kod blokları içindeki [[...]] bağlantı değildir.
import { keyedResolve } from "./yerlesim.mjs";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";

export type BrainNotType = "kimlik" | "kural" | "ders" | "karar" | "referans";

export interface BrainNode {
  /** Beyin köküne göre yol, `.md`'siz, `/` ayraçlı (ör. `dersler/rapor-pdf`). */
  id: string;
  /** Bağlantıda yazılacak kısa ad. */
  ad: string;
  tur: BrainNotType;
  baslik: string;
  aciklama: string | null;
  /** Beyin köküne göre dosya yolu, `/` ayraçlı. */
  yol: string;
  /** Frontmatter hariç Markdown. */
  icerik: string;
  giden: number;
  gelen: number;
}

export interface BrainEdge {
  kaynak: string;
  hedef: string;
}

export interface BrainNetwork {
  uretildi: string;
  dugumler: BrainNode[];
  kenarlar: BrainEdge[];
  /** Hedefi bulunamayan ya da belirsiz bağlantılar. */
  kopuk: { kaynak: string; yazilan: string }[];
  /** Ne giden ne gelen bağlantısı olan notlar. */
  baglantisiz: string[];
}

const DIRECTORY_NAMES = new Set(["index.md", "memory.md"]);

const isFolder = (p: string): boolean => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** `kok` altındaki .md dosyaları (göreli, `/` ayraçlı); `.git` atlanır. */
function mdFiles(root: string, relative = ""): string[] {
  const directory = join(root, relative);
  if (!isFolder(directory)) return [];
  const result: string[] = [];
  for (const name of readdirSync(directory).sort()) {
    if (name.startsWith(".")) continue;
    const g = relative ? `${relative}/${name}` : name;
    if (isFolder(join(root, g))) result.push(...mdFiles(root, g));
    else if (name.toLowerCase().endsWith(".md")) result.push(g);
  }
  return result;
}

const unquoted = (s: string): string => s.trim().replace(/^(["'])(.*)\1$/, "$2");

/** Basit frontmatter: yalnız üst düzey `name` ve `description`. */
export function frontmatterSeparate(text: string): {
  name?: string;
  description?: string;
  govde: string;
} {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { govde: text.replace(/^\uFEFF/, "") };
  const result: { name?: string; description?: string; govde: string } = {
    govde: text.slice(m[0].length),
  };
  for (const line of m[1]!.split(/\r?\n/)) {
    const a = /^(name|description):\s*(.*)$/.exec(line);
    if (a?.[2]) result[a[1] as "name" | "description"] = unquoted(a[2]);
  }
  return result;
}

/** Metindeki `[[ad]]`, `[[ad|görünen]]`, `[[ad#bölüm]]` hedefleri; kod blokları ve satır içi kod hariç. */
export function connectionsExtract(body: string): string[] {
  const clean = body.replace(/```[\s\S]*?(```|$)/g, "").replace(/`[^`\n]*`/g, "");
  const result: string[] = [];
  for (const m of clean.matchAll(/\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g)) {
    const name = m[1]!.trim();
    if (name && !result.includes(name)) result.push(name);
  }
  return result;
}

interface Candidate {
  id: string;
  yol: string;
  tur: BrainNotType;
  ad: string;
  adlar: string[];
}

function candidates(brain: string): Candidate[] {
  const result: Candidate[] = [];
  // Beyin içi klasörün diskteki adı (kimlik → identity …; yerlesim.mjs).
  const place = (old: string) => basename(keyedResolve(brain, "veri/beyin", old));
  const add = (path: string, kind: BrainNotType, name: string, extraNames: string[] = []) => {
    const id = path.replace(/\.md$/i, "");
    result.push({ id, yol: path, tur: kind, ad: name, adlar: [id, name, ...extraNames] });
  };
  for (const [folder, kind] of [
    ["kimlik", "kimlik"],
    ["kurallar", "kural"],
    ["dersler", "ders"],
  ] as const) {
    for (const g of mdFiles(brain, place(folder))) {
      if (DIRECTORY_NAMES.has(basename(g).toLowerCase())) continue;
      add(g, kind, basename(g, ".md"));
    }
  }
  const projectsName = place("projeler");
  const projects = join(brain, projectsName);
  if (isFolder(projects))
    for (const p of readdirSync(projects).sort()) {
      for (const name of ["decisions.md", "kararlar.md"])
        if (existsSync(join(projects, p, name))) {
          add(`${projectsName}/${p}/${name}`, "karar", `${p}/${name.replace(/\.md$/, "")}`);
          break;
        }
    }
  const referencesName = place("referanslar");
  for (const g of mdFiles(brain, referencesName)) {
    if (basename(g) !== "NEDEN.md" || g.split("/").length < 3) continue;
    add(g, "referans", g.slice(`${referencesName}/`.length, -"/NEDEN.md".length));
  }
  return result;
}

/** Beyindeki notları ve aralarındaki bağlantıları okur. Beyin yoksa boş ağ döner. */
export function brainNetwork(brain: string, now: Date = new Date()): BrainNetwork {
  const notes = candidates(brain).map((a) => {
    const fm = frontmatterSeparate(readFileSync(join(brain, a.yol), "utf8"));
    const h1 = /^#\s+(.+)$/m.exec(fm.govde)?.[1]?.trim();
    if (fm.name && !a.adlar.includes(fm.name)) a.adlar.push(fm.name);
    return {
      a,
      baslik: h1 || fm.name || a.ad,
      aciklama: fm.description ?? null,
      icerik: fm.govde,
      hedefler: connectionsExtract(fm.govde),
    };
  });

  // Ad → not kimlikleri (büyük/küçük harf fark etmez). Kimlik her zaman tek nota çözülür.
  const dictionary = new Map<string, Set<string>>();
  for (const { a } of notes)
    for (const name of a.adlar) {
      const k = name.toLowerCase();
      if (!dictionary.has(k)) dictionary.set(k, new Set());
      dictionary.get(k)!.add(a.id);
    }
  const ids = new Map(notes.map(({ a }) => [a.id.toLowerCase(), a.id]));
  const resolve = (written: string): string | null => {
    const k = written.replace(/\.md$/i, "").replace(/\\/g, "/").toLowerCase();
    const id = ids.get(k);
    if (id) return id;
    const s = dictionary.get(k);
    return s?.size === 1 ? [...s][0]! : null;
  };

  const edges: BrainEdge[] = [];
  const disconnected: BrainNetwork["kopuk"] = [];
  const key = new Set<string>();
  for (const n of notes)
    for (const written of n.hedefler) {
      const target = resolve(written);
      if (!target) disconnected.push({ kaynak: n.a.id, yazilan: written });
      else if (target !== n.a.id && !key.has(`${n.a.id}\n${target}`)) {
        key.add(`${n.a.id}\n${target}`);
        edges.push({ kaynak: n.a.id, hedef: target });
      }
    }

  const nodes: BrainNode[] = notes.map((n) => ({
    id: n.a.id,
    ad: n.a.ad,
    tur: n.a.tur,
    baslik: n.baslik,
    aciklama: n.aciklama,
    yol: n.a.yol,
    icerik: n.icerik,
    giden: edges.filter((k) => k.kaynak === n.a.id).length,
    gelen: edges.filter((k) => k.hedef === n.a.id).length,
  }));
  return {
    uretildi: now.toISOString(),
    dugumler: nodes,
    kenarlar: edges,
    kopuk: disconnected,
    baglantisiz: nodes.filter((d) => !d.giden && !d.gelen).map((d) => d.id),
  };
}
