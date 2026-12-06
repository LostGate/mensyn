# Teknik — Mensyn

## Yığın
- Node 24 LTS, npm workspaces, TypeScript (paketler kaynak olarak dışa aktarılır).
- Veri: SQLite (better-sqlite3, WAL) + Drizzle; migrasyonlar `packages/db/drizzle/`, koordinatör açılışta uygular. DB `<kök>\veri\workspace.db`.
- Arayüz: Next.js (App Router), Tailwind; tüm Türkçe metinler `apps/web/src/lib/strings.ts`.
- Test: vitest; ESLint + Prettier.
