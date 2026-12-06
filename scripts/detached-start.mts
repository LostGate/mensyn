// Komutu çağıranın süreç ağacı DIŞINDA, penceresiz başlatır (koordinatörün canlı güncellemede
// kullandığı ayriBaslat). live-update.ps1 elle çalıştırılınca kendini bununla yeniden açar: başlatan
// terminal ya da komut zaman aşımı kapansa da güncelleme yarıda kalmaz (2026-10-29 22:37).
//   node node_modules/tsx/dist/cli.mjs scripts/detached-start.mts <komut> [argümanlar…]
import { startSeparate } from "../apps/coordinator/src/detached-process";

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error("kullanım: detached-start.mts <komut> [argümanlar…]");
  process.exit(2);
}
startSeparate(command, args, { cwd: process.cwd() });
