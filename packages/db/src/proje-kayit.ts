// Proje kaydı (2026-10-21): var olan depoyu projeye ekler, görünen adı değiştirir.
// Slug (oturum adı, klasör bağı) değişmez; yalnız `name` kenar çubuğunda görünür.
import { eq } from "drizzle-orm";
import type { Db } from "./client";
import { projects } from "./schema";

/** Görünen adı değiştirir; proje yoksa false. */
export function projectNameChange(db: Db, slug: string, name: string): boolean {
  return db.update(projects).set({ name: name }).where(eq(projects.slug, slug)).run().changes > 0;
}

/** Yeni proje satırı ekler (en sona); slug doluysa hata atar. */
export function projectAdd(
  db: Db,
  p: { slug: string; ad: string; repoPath: string; renk?: string },
): void {
  if (db.select().from(projects).where(eq(projects.slug, p.slug)).get())
    throw new Error(`Bu slug zaten var: ${p.slug}`);
  const maxPriority = Math.max(
    0,
    ...db
      .select()
      .from(projects)
      .all()
      .map((x) => x.priority),
  );
  db.insert(projects)
    .values({
      slug: p.slug,
      name: p.ad,
      category: "aktif",
      priority: maxPriority + 1,
      repoPath: p.repoPath,
      accentColor: p.renk ?? "blue",
    })
    .run();
}
