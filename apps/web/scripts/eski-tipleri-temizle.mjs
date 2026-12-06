// Derlemeden önce .next ve .next-b altındaki üretilmiş tip dosyalarını siler. tsconfig iki derleme klasörünün
// types/ klasörünü de kapsar; etkin olmayan klasördeki eski validator.ts silinmiş sayfaları (ör. eski
// eski bir sayfa yolu) aradığı için derleme "Cannot find module" ile düşüyordu (2026-10-12). Tipler her derlemede
// yeniden üretilir; çalışan sunucu bunları kullanmaz.
import { isMainModule } from "../../../packages/shared/src/main-module.mjs";
import { rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const TIP_KLASORLERI = [".next", ".next-b"].flatMap((d) => [
  join(d, "types"),
  join(d, "dev", "types"),
]);

export function eskiTipleriTemizle(webDir) {
  for (const k of TIP_KLASORLERI) rmSync(join(webDir, k), { recursive: true, force: true });
}

if (isMainModule(import.meta.url))
  eskiTipleriTemizle(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
