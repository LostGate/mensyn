// Kenar çubuğundan açılan ayrı masaüstü uygulamaları: ad → kurulumun bıraktığı Başlat menüsü kısayolu.
// Liste sahibin kurulumuna özel `apps/web/external-apps.json` dosyasından gelir (next.config derlemede
// WORKSPACE_EXTERNAL_APPS'e gömer); açık kaynak paketinde dosya yok, liste boş, kenar çubuğunda grup çıkmaz.
import { join } from "node:path";

type Texts = { en: string; tr: string };

export interface ExternalApp {
  name: string;
  shortcut: string;
  icon?: string;
  label: Texts;
  title: Texts;
  missing: Texts;
}

const isTexts = (x: unknown): x is Texts =>
  !!x && typeof (x as Texts).en === "string" && typeof (x as Texts).tr === "string";

/** Gömülü listeyi okur; bozuk ya da eksik öğe atlanır. */
export function externalApps(
  raw: string | undefined = process.env.WORKSPACE_EXTERNAL_APPS,
): ExternalApp[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter(
      (a): a is ExternalApp =>
        !!a &&
        typeof a.name === "string" &&
        typeof a.shortcut === "string" &&
        // Kısayol yalnız dosya adı: klasör atlaması yok.
        /^[^\\/:*?"<>|]+\.lnk$/i.test(a.shortcut) &&
        isTexts(a.label) &&
        isTexts(a.title) &&
        isTexts(a.missing),
    );
  } catch {
    return [];
  }
}

export function shortcutPath(
  name: string,
  env: Record<string, string | undefined> = process.env,
  apps: ExternalApp[] = externalApps(),
) {
  const file = apps.find((a) => a.name === name)?.shortcut;
  if (!file || !env.APPDATA) return null;
  return join(env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", file);
}
