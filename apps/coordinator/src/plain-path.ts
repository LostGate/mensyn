// PATH sadeleştirme: iç içe kabuklar ve npm her çalıştırmada aynı klasörleri yeniden ekleyince PATH
// Windows'ta ~8 bin karakteri aşıyor; cmd.exe o zaman `tsc`, `next` gibi .cmd'leri bulamıyor
// ("'tsc' is not recognized"). Yinelenen girdiler (büyük/küçük harf ve eğik çizgi farkı dahil) atılır.
import { delimiter } from "node:path";

export function plainPath(
  value: string,
  separator: string = delimiter,
  caseInsensitive = process.platform === "win32",
): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of value.split(separator)) {
    const p = part.trim();
    if (!p) continue;
    let key = p.replace(/\//g, "\\").replace(/\\+$/, "");
    if (caseInsensitive) key = key.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out.join(separator);
}

/**
 * Ortamın kopyası: PATH (Windows'ta `Path` da olabilir) tek anahtarda ve sadeleşmiş.
 * Dönüş tipi ProcessEnv kalır: Next, web derlemesinde ProcessEnv'e zorunlu NODE_ENV ekler ve
 * Record<string, string> o zaman spawn seçeneklerinin `env` alanına uymaz.
 */
export function plainEnvironment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out = { ...env };
  const paths: string[] = [];
  let key = "PATH";
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) {
      delete out[k];
    } else if (k.toUpperCase() === "PATH") {
      key = k;
      paths.push(v);
      delete out[k];
    }
  }
  if (paths.length) out[key] = plainPath(paths.join(delimiter));
  return out;
}
