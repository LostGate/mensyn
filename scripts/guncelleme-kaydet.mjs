// Eski ad (2026-12-04): betik artık scripts/record-update.mjs. Eski yolu çağıranlar (güncelleme sırasında
// eski koordinatör ya da canlı güncelleme betiği) için ince sarmalayıcı; argümanlar aynen geçer.
import { fileURLToPath } from "node:url";

process.argv[1] = fileURLToPath(new URL("./record-update.mjs", import.meta.url));
await import("./record-update.mjs");
