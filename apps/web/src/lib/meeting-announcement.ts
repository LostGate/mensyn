// Toplantı duyurusunda tek koordinatör (2026-11-04, kullanıcı): "bütün koordinatörlere" giden mesajı
// (ör. "15-20 dk içinde kapatıyorum") genel ve proje koordinatörü aynı çalışana ayrı ayrı iletiyordu.
// Her koordinatöre giden metne, işi kimin verdiği kaydından (`<veri>/ekip/is-sahipleri.json`,
// apps/coordinator team/task-owner.ts) "senin iş verdiğin çalışanlar" notu eklenir: çalışana yalnız işini
// veren koordinatör yazar; kaydı olmayan çalışana yalnız genel koordinatör yazar.
import { dataPlaceResolve, stateFile } from "@workspace/shared/yerlesim";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { GENERAL_COORDINATOR_PROJECTS } from "@workspace/shared";
import { freshWorkerRoles } from "./team-server";

/** Kayıttan gerekli olan kısım: işi veren koordinatörün oturum adı (deneme öneki olabilir). */
export type TaskOwners = Record<string, { koordinator?: unknown } | undefined>;

/** Oturum adının koordinatör projesi: `koordinator` (ya da genele katılan proje) → null. */
function ownerProject(name: string): string | null {
  const slug = /koordinator-([a-z0-9._-]+)$/i.exec(name.trim())?.[1]?.toLowerCase() ?? null;
  return slug && !GENERAL_COORDINATOR_PROJECTS.includes(slug) ? slug : null;
}

/** Oturum (null: genel, slug: proje) için duyuru notu. */
export function announcementNote(
  project: string | null,
  owners: TaskOwners,
  roles: readonly { id: string; label: string }[] = freshWorkerRoles(),
): string {
  const name = (r: { id: string; label: string }) => `${r.label} (${r.id})`;
  const my: string[] = [];
  const orphan: string[] = [];
  for (const r of roles) {
    const k = owners[r.id]?.koordinator;
    if (typeof k !== "string" || !/koordinator/i.test(k)) orphan.push(name(r));
    else if (ownerProject(k) === project) my.push(name(r));
  }
  const list = my.length ? my.join(", ") : "none";
  if (project)
    return (
      `[System · forward the announcement to a worker only if you gave them their latest task. Workers you gave tasks to: ${list}.` +
      (my.length ? "]" : " Do not forward it to any worker.]")
    );
  return (
    `[System · forward the announcement to a worker only if you gave them their latest task; do not write to one whose task belongs to another coordinator. ` +
    `Workers you gave tasks to: ${list}. With no record (only you write to them): ${orphan.length ? orphan.join(", ") : "none"}.]`
  );
}

/** `DB_PATH`in yanındaki ekip klasöründen iş sahipleri; okunamazsa boş. */
export function readTaskOwners(dbPath = process.env.DB_PATH): TaskOwners {
  if (!dbPath) return {};
  try {
    const v = JSON.parse(
      readFileSync(
        stateFile(dataPlaceResolve(dirname(dbPath), "ekip"), "is-sahipleri.json"),
        "utf8",
      ),
    ) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as TaskOwners) : {};
  } catch {
    return {};
  }
}
