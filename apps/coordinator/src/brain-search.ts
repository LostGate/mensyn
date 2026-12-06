// `beyin ara`: geçmiş Claude Code sohbet kayıtlarında (~/.claude/projects/*/*.jsonl) yerel arama.
// Dışarıya veri gitmez, ek paket yok. Türkçe harfler katlanır (çalışma = calisma), büyük/küçük fark etmez;
// sorgudaki her sözcük aynı mesajda geçmeli.
import { createReadStream, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

export interface SearchResult {
  dosya: string;
  proje: string;
  oturum: string;
  zaman: string;
  rol: "user" | "assistant";
  parca: string;
}

export interface SearchOptions {
  /** Proje klasörü adında geçmesi gereken metin (ör. `roblox`). */
  proje?: string | undefined;
  /** Yalnız son N günde değişen kayıtlar. */
  gun?: number | undefined;
  rol?: "user" | "assistant" | undefined;
  limit?: number | undefined;
  kok?: string | undefined;
}

const LETTER: Record<string, string> = { ı: "i", ş: "s", ğ: "g", ü: "u", ö: "o", ç: "c" };

/** Arama için katlama: küçük harf + Türkçe harfler düz Latin. */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/[ışğüöç]/g, (h) => LETTER[h]!)
    .replace(/i̇/g, "i");
}

/** Kayıt satırından okunur mesaj metni (kullanıcı/asistan metni; araç çıktıları ve düşünceler hariç). */
export function fromLineMessage(
  line: string,
): { rol: "user" | "assistant"; metin: string; zaman: string; oturum: string } | null {
  let o: {
    type?: string;
    isMeta?: boolean;
    timestamp?: string;
    sessionId?: string;
    message?: { role?: string; content?: unknown };
  };
  try {
    o = JSON.parse(line);
  } catch {
    return null;
  }
  if ((o.type !== "user" && o.type !== "assistant") || o.isMeta || !o.message) return null;
  const c = o.message.content;
  const text =
    typeof c === "string"
      ? c
      : Array.isArray(c)
        ? c
            .filter((b): b is { type: string; text: string } => b?.type === "text")
            .map((b) => b.text)
            .join("\n")
        : "";
  if (!text.trim()) return null;
  return { rol: o.type, metin: text, zaman: o.timestamp ?? "", oturum: o.sessionId ?? "" };
}

function getPart(text: string, tiered: string, term: string): string {
  const i = Math.max(0, tiered.indexOf(term));
  const bas = Math.max(0, i - 80);
  const s = text
    .slice(bas, i + 160)
    .replace(/\s+/g, " ")
    .trim();
  return `${bas > 0 ? "…" : ""}${s}${i + 160 < text.length ? "…" : ""}`;
}

export async function searchBrain(query: string, sec: SearchOptions = {}): Promise<SearchResult[]> {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const root = sec.kok ?? join(homedir(), ".claude", "projects");
  const limit = sec.limit ?? 20;
  const cutoff = sec.gun ? Date.now() - sec.gun * 86_400_000 : 0;

  const files: { yol: string; proje: string; mtime: number }[] = [];
  for (const project of readdirSync(root)) {
    if (sec.proje && !fold(project).includes(fold(sec.proje))) continue;
    let name: string[];
    try {
      name = readdirSync(join(root, project)).filter((f) => f.endsWith(".jsonl"));
    } catch {
      continue;
    }
    for (const f of name) {
      const path = join(root, project, f);
      const mtime = statSync(path).mtimeMs;
      if (mtime >= cutoff) files.push({ yol: path, proje: project, mtime });
    }
  }
  files.sort((a, b) => b.mtime - a.mtime);

  const result: SearchResult[] = [];
  for (const d of files) {
    const lines = createInterface({
      input: createReadStream(d.yol, "utf8"),
      crlfDelay: Infinity,
    });
    const found: SearchResult[] = [];
    for await (const line of lines) {
      // Hızlı ön eleme: JSON çözmeden ilk terimin ham satırda olması (kaçışlı karakterlerde kaçabilir,
      // bu yüzden yalnız ASCII terimde uygulanır).
      if (/^[\x20-\x7e]+$/.test(terms[0]!) && !fold(line).includes(terms[0]!)) continue;
      const m = fromLineMessage(line);
      if (!m || (sec.rol && m.rol !== sec.rol)) continue;
      const tiered = fold(m.metin);
      if (!terms.every((t) => tiered.includes(t))) continue;
      found.push({
        dosya: d.yol,
        proje: d.proje,
        oturum: m.oturum,
        zaman: m.zaman,
        rol: m.rol,
        parca: getPart(m.metin, tiered, terms[0]!),
      });
    }
    // Dosya içinde en yeni mesaj önce.
    result.push(...found.reverse());
    if (result.length >= limit) break;
  }
  return result.slice(0, limit);
}
