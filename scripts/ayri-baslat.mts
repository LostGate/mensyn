// Eski ad (2026-12-04): betik artık scripts/detached-start.mts. Eski yolu çağıranlar (güncelleme sırasında
// eski koordinatör ya da canlı güncelleme betiği) için ince sarmalayıcı; argümanlar aynen geçer.
import { fileURLToPath } from "node:url";

process.argv[1] = fileURLToPath(new URL("./detached-start.mts", import.meta.url));
await import("./detached-start.mts");
