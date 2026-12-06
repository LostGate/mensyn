// Başlangıç verisi (PLAN 9.3 "Seed"): (isteğe bağlı) robot kolu projesi, roller, rol durumları, varsayılan ayarlar.
// Tekrar çalıştırılabilir: var olan kayıtlara dokunmaz (rol adı ve etkinliği hariç: koddan eşitlenir).
import { DEFAULT_SETTINGS, ROLES } from "@workspace/shared";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "./client";
import { projects, roleStatus, roles, settings, subscriptions } from "./schema";

export interface SeedOptions {
  /** <kök> kökü; proje depo yolu bundan türetilir. */
  workspaceRoot: string;
  /** Örnek robot kolu projesi eklensin mi (varsayılan evet; temiz kurulumda .env WORKSPACE_SAMPLE_PROJECT=0). */
  sampleProject?: boolean;
}

export function seed(db: Db, options: SeedOptions): { projects: number; roles: number } {
  const repoPath = `${options.workspaceRoot.replace(/[\\/]+$/, "")}\\projeler\\robot-projesi`;

  const projectResult = { changes: 0 };
  if (options.sampleProject !== false)
    projectResult.changes = db
      .insert(projects)
      .values({
        slug: "robot-projesi",
        name: "Sample Robotics",
        category: "aktif",
        priority: 1,
        repoPath,
        accentColor: "blue",
      })
      .onConflictDoNothing({ target: projects.slug })
      .run().changes;

  // Ürün adı değişimi (2026-12-06, Workspace → Mensyn): sistemin kendi projesi eski varsayılan adı
  // taşıyorsa yeni ada çekilir; kullanıcının verdiği başka bir ada dokunulmaz. Slug aynı kalır.
  db.update(projects)
    .set({ name: "Mensyn" })
    .where(and(eq(projects.slug, "workspace"), eq(projects.name, "Workspace")))
    .run();

  let roleCount = 0;
  const existing = new Set(
    db
      .select({ code: roles.code })
      .from(roles)
      .all()
      .map((r) => r.code),
  );
  for (const role of ROLES) {
    db.insert(roles)
      .values({
        code: role.code,
        displayName: role.displayName,
        node: "masaustu",
        active: role.activeInPhase1,
        allowedTools: [],
      })
      // Rol tanımı koddan gelir: ad ve etkinlik her açılışta eşitlenir (yeni açılan roller için).
      .onConflictDoUpdate({
        target: roles.code,
        set: { displayName: role.displayName, active: role.activeInPhase1 },
      })
      .run();
    if (!existing.has(role.code)) roleCount++;
    if (role.phase !== null) {
      db.insert(roleStatus)
        .values({ role: role.code, status: role.activeInPhase1 ? "bosta" : "erisilemez" })
        .onConflictDoNothing({ target: roleStatus.role })
        .run();
      if (role.activeInPhase1) {
        db.update(roleStatus)
          .set({ status: "bosta" })
          .where(and(eq(roleStatus.role, role.code), eq(roleStatus.status, "erisilemez")))
          .run();
      }
    }
  }

  // PLAN bölüm 3'te bilinen abonelik; tablo boşsa bir kez eklenir (yenileme günü Direktör'de).
  // Yalnızca ilk sütunlar yazılır: seed, daha eski şemadaki veritabanında da güvenle çalışsın.
  if (db.select({ id: subscriptions.id }).from(subscriptions).all().length === 0) {
    db.run(
      sql`INSERT INTO subscriptions (id, name, monthly_fee, currency, notes) VALUES (${crypto.randomUUID()}, 'Claude Max 5x', 100, 'USD', 'Yenileme gününü girin')`,
    );
  }

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    db.insert(settings).values({ key, value }).onConflictDoNothing({ target: settings.key }).run();
  }

  return { projects: projectResult.changes, roles: roleCount };
}
