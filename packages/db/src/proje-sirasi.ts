// Kenar çubuğundaki proje sırası (settings tablosu, slug listesi). Sürükle-bırak ile değişir.
// Tek sıra (2026-12-03 sahip kararı): yazılan sıra projects.priority'ye de yansır. Koordinatör küçük
// priority değerini önce alır (orderBy asc), bu yüzden sıradaki ilk proje priority 1 olur.
import { asc, eq } from "drizzle-orm";
import type { Db } from "./client";
import { projects } from "./schema";
import { PROJECT_ORDER_KEY } from "@workspace/shared";
import { readSetting, writeSetting } from "./settings";

const SLUG = /^[A-Za-z0-9][\w.-]{0,99}$/;

export function projectOrderRead(db: Db): string[] {
  const v = readSetting(db, PROJECT_ORDER_KEY);
  if (!v) return [];
  try {
    const list: unknown = JSON.parse(v);
    return Array.isArray(list)
      ? list.filter((s): s is string => typeof s === "string" && SLUG.test(s))
      : [];
  } catch {
    return [];
  }
}

/** Sırayı yazar; tekrarlar ve geçersiz slug'lar atılır. */
export function projectOrderWrite(db: Db, slugs: string[]): string[] {
  const clean = [...new Set(slugs)].filter((s) => SLUG.test(s));
  const value = JSON.stringify(clean);
  writeSetting(db, PROJECT_ORDER_KEY, value);
  // Kayıtlı sıra priority'ye eşitlenir; listede olmayan projeler mevcut sıralarıyla sona kalır.
  if (clean.length > 0) {
    const all = db.select().from(projects).orderBy(asc(projects.priority)).all();
    const place = new Map(clean.map((s, i) => [s, i]));
    const ordered = [
      ...all
        .filter((p) => place.has(p.slug))
        .sort((a, b) => place.get(a.slug)! - place.get(b.slug)!),
      ...all.filter((p) => !place.has(p.slug)),
    ];
    ordered.forEach((p, i) => {
      if (p.priority !== i + 1)
        db.update(projects)
          .set({ priority: i + 1 })
          .where(eq(projects.slug, p.slug))
          .run();
    });
  }
  return clean;
}

/**
 * Projeleri kayıtlı sıraya dizer. Sırada olmayanlar (yeni eklenen) gelen sıralarını koruyarak
 * sona eklenir; sırada olup artık var olmayan slug'lar yok sayılır.
 */
export function sortByProjectOrder<T extends { slug: string }>(list: T[], order: string[]): T[] {
  const place = new Map(order.map((s, i) => [s, i]));
  return list
    .map((p, i) => ({ p, k: place.get(p.slug) ?? order.length + i }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.p);
}
