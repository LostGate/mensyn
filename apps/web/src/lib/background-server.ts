// "Arkada ne var" penceresinin sunucu tarafı (2026-12-03): nazik paneli + ekip kaydındaki arka plan
// komutları → ArkadaVeri; bir işin çıktı dosyasını güvenle çözer (yalnız bilinen günlük ya da kayıttaki
// komutun dosyası; istemciden yol alınmaz).
import { statSync } from "node:fs";
import { getTeamActivity, type TeamActivity } from "@workspace/db";
import { logPath } from "@workspace/nazik/output-log.mjs";
import { panelData } from "@workspace/nazik/panel.mjs";
import { teamName, address } from "@workspace/shared";
import {
  backgroundList,
  finishedList,
  type Namer,
  type BackgroundData,
  type OutputSource,
  type RoleCommand,
} from "./background";
import { getDb } from "./db";

export const namer = (): Namer => ({ rolAdi: (r) => teamName(r), kullanici: address() });

/** Ekip kaydındaki süren arka plan komutları (rol ve projesiyle). */
export function roleCommands(activity: TeamActivity | null): RoleCommand[] {
  if (!activity) return [];
  return Object.entries(activity.members).flatMap(([role, u]) =>
    (u.backgroundCommands ?? []).map((k) => ({
      rol: role,
      id: k.id,
      ...(k.name ? { ad: k.name } : {}),
      komut: k.command,
      ...(k.output ? { cikti: k.output } : {}),
      ...(k.targets ? { hedefler: k.targets } : {}),
      zaman: k.time,
      ...(u.task?.project ? { proje: u.task.project } : {}),
    })),
  );
}

const mtime = (path: string): number | undefined => {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return undefined;
  }
};

/** Komutun en son yazılan çıktı dosyası: Claude Code'un dosyası ya da yönlendirdiği log. */
export function commandFile(k: Pick<RoleCommand, "cikti" | "hedefler">): string | undefined {
  let en: { yol: string; t: number } | undefined;
  for (const path of [k.cikti, ...(k.hedefler ?? [])]) {
    if (!path) continue;
    const t = mtime(path);
    if (t !== undefined && (!en || t > en.t)) en = { yol: path, t };
  }
  return en?.yol ?? k.cikti;
}

function readActivity(): TeamActivity | null {
  try {
    return getTeamActivity(getDb());
  } catch {
    return null;
  }
}

/** Çalışanların süren (sessiz olmayan) arka plan komutu sayısı: kenar çubuğundaki hap için. */
export function workerCommandCount(v: ReturnType<typeof panelData> = panelData()): number {
  return backgroundList(v, roleCommands(readActivity()), namer(), v.now, (k) => {
    const path = commandFile(k);
    return path ? mtime(path) : undefined;
  }).filter((g) => g.kaynak === "komut" && g.durum === "calisiyor").length;
}

export function backgroundData(): BackgroundData {
  const v = panelData();
  const a = namer();
  const commands = roleCommands(readActivity());
  return {
    now: v.now,
    slot: v.slot,
    isler: backgroundList(v, commands, a, v.now, (k) => {
      const path = commandFile(k);
      return path ? mtime(path) : undefined;
    }),
    biten: finishedList(v.biten, a),
    odak: v.odak,
  };
}

/** Kayıttaki komut (rol + iş kimliği); yoksa null. */
export function findCommand(role: string, id: string): RoleCommand | null {
  return roleCommands(readActivity()).find((k) => k.rol === role && k.id === id) ?? null;
}

/** Çıktı kaynağının dosya yolu; bilinmeyen kaynakta null. */
export function outputFile(k: OutputSource): string | null {
  if (k.tur === "log") return logPath(k.ad);
  const command = findCommand(k.rol, k.id);
  return command ? (commandFile(command) ?? null) : null;
}

/** Sorgu dizgisinden çıktı kaynağı: `log=<ad>` ya da `role=<rol>&id=<id>`. */
export function readSource(q: URLSearchParams): OutputSource | null {
  const log = q.get("log");
  if (log) return { tur: "log", ad: log };
  const role = q.get("role");
  const id = q.get("id");
  if (role && id && /^[\w-]{1,64}$/.test(role) && /^[\w-]{1,64}$/.test(id))
    return { tur: "komut", rol: role, id };
  return null;
}
