// Kenar çubuğundan açılan ayrı masaüstü uygulamaları: ad → kurulumun bıraktığı Başlat menüsü kısayolu.
import { join } from "node:path";

const SHORTCUTS: Record<string, string> = { "video-projesi": "Video Lab.lnk" };

export function shortcutPath(name: string, env: Record<string, string | undefined> = process.env) {
  const file = Object.hasOwn(SHORTCUTS, name) ? SHORTCUTS[name] : undefined;
  if (!file || !env.APPDATA) return null;
  return join(env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", file);
}
