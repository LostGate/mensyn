# Kimlik — Mensyn

## Amaç
Kişisel yapay zekâ ekibi sistemi. Yönetici tek arayüzden yazar; koordinatör işi bir çalışana verir, sonuç onaya gelir. Claude aboneliğiyle oturum açılmış Claude Code kimliğiyle çalışır; API anahtarı kullanılmaz.

## Kapsam
- `apps/coordinator` — arka plan servisi (ekip terminalleri, kuyruk, onaylar)
- `apps/web` — arayüz (Next.js, yalnızca 127.0.0.1)
- `apps/desktop` — masaüstü uygulaması (Electron)
- `packages/*` — veritabanı, ortak tipler, istemler ve yardımcı araçlar

## Sınırlar
- OneDrive, Masaüstü, Belgeler klasörleri kullanılmaz.
