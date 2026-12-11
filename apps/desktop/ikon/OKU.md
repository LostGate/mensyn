# Mensyn logosu

Fikir (tek cümle): koordinatörün çevresinde altı çalışan. Ortada kil turuncusu daire (koordinatör), çevresinde sivri tepeli altıgen düzende altı krem nokta (ekip). Flat, gradyan yok, cam efekti yok.

Geçmiş: 2026-10-22 Workspace işareti olarak çizildi; 2026-12-06 yerini "m" işareti (M3/v3) aldı; 2026-12-10 Yöneticinin isteğiyle bu işarete geri dönüldü. İşaret geometrisi ve renkleri 2026-10-22 sürümüyle aynı (`2fae8f49~1`), yalnız yazı "Workspace" → "Mensyn".

## Renkler (uygulamanın koyu paleti)

| Rol                       | HEX       | Not                                                     |
| ------------------------- | --------- | ------------------------------------------------------- |
| Zemin                     | `#151515` | koyu görev çubuğunda ayrılsın diye %13 beyaz ince kenar |
| Nokta / yazı (koyu zemin) | `#f0efec` | zemine karşı 15,9:1                                     |
| Koordinatör (koyu zemin)  | `#da7250` | zemine karşı 5,7:1                                      |
| Nokta / yazı (açık zemin) | `#141413` | açık zemine (#f2f1ec) karşı 16,3:1                      |
| Koordinatör (açık zemin)  | `#c35834` |                                                         |

Tek renk sürüm (siyah ya da beyaz) anlamı korur: merkez ve noktalar aynı renk.

## Geometri ve boyutlar

- 1024 birimde: merkez r=108, nokta r=66, halka R=284 (dış çap 700). 24–48 px katmanı kalın: 124 / 80 / 296.
- 16–20 px katmanı piksele oturtulur: noktalar 2×2, merkez 4×4 piksel (`PIXEL16`). Uygulamadaki 24 px ızgara (`mensyn-mark.tsx`): noktalar 4×4, merkez 6×6.
- Koruma boşluğu: işaretin çevresinde bir nokta çapı. En küçük kullanım: simge 16 px, yatay logo 20 px yükseklik.
- Yatay logo: işaretin dış çapı büyük harfin 2 katı, aralık nokta çapının 1,35 katı. Dikey logo: işaret büyük harfin 3 katı, aralık nokta çapının 1,2 katı.

## Yazı

Geist 600 (eski Workspace yazısıyla aynı aile ve kalınlık), aralık −%1,2; Geist'in kendi kerning'i (GPOS) üstüne `OPTICAL` düzeltmesi (s-y ve y-n biraz açılır, M-e azıcık sıkılır). SIL OFL 1.1 (`Geist-OFL.txt`): ticari kullanım ve yazılımla dağıtım serbest. Logo yazısı yola çevrilir, yazı tipi gömülmez. Üretici `.woff2` okumak için Python `brotli` paketine ihtiyaç duyar (`pip install brotli`).

## Dosyalar

`python apps/desktop/ikon/ikon_uret.py` hepsini üretir (`marka/` her seferinde baştan yazılır):

- `apps/desktop/workspace.ico` (16, 20, 24, 32, 40, 48, 64, 128, 256; pencere, görev çubuğu, masaüstü kısayolu, yükleyici), `apps/web/src/app/favicon.ico` (16/32/48)
- `apps/web/public/ikon-192.png`, `ikon-512.png` (PWA, maskable güvenli alan içinde), `apple-touch-icon.png` (köşesiz), `bildirim-rozeti.png` (zeminsiz beyaz işaret)
- `mensyn-ikon.svg`, `mensyn-ikon-kucuk.svg` (simge kaynağı; yükleyici sihirbaz görselleri `scripts/installer/art.mjs` bunu kullanır)
- `marka/`: `isaret-*`, `isaret-16px-*` (piksel ızgarası; `-simge` koyu karolu), `yatay-*`, `dikey-*`; her biri `koyu-zemin`, `acik-zemin`, `tek-renk-siyah`, `tek-renk-beyaz` sürümde SVG + vektör PDF + PNG; `simge-1024.png`, `simge-16.png`, `simge-32.png`
- `docs/images/mensyn-logo-dark.svg` / `-light.svg` (README; yatay koyu/açık zemin sürümü)

## Kullanıldığı yerler

- Masaüstü ve Başlat menüsü `Mensyn.lnk` → `apps\desktop\workspace.ico` (`scripts/desktop-shortcut.ps1`); Electron penceresi, görev çubuğu ve Windows bildirimi aynı dosya (`main.cjs` `ICON`). Yükleyici (Setup.exe) simgesi de bu dosya (`scripts/installer/build.mjs` → `mensyn.ico`).
- Yükleme/hata ekranı: `main.cjs` `markSvg()` (işaret; ortadaki koordinatör nabız gibi atar).
- Kenar çubuğu proje listesinde Mensyn projesi (slug `workspace`): `apps/web/src/components/workspace-mark.tsx` (16 px ızgara, `PIXEL16` ile aynı).
- Koordinatör sohbetinin boş hâli ve karşılama: `apps/web/src/components/mensyn-mark.tsx`; çalışan noktaları boşta sakin süzülür, açılınca kısa giriş, koordinatör çalışırken koordinatörden dışa dalga (`globals.css` `mensyn-*`; renk `light-dark()` ile temaya göre; azaltılmış harekette durağan). `px={16|24}` piksel ızgarası.
- iPhone açılış görseli `apps/web/src/app/acilis/[ad]/route.tsx` ve çevrimdışı kabuk `apps/web/public/cevrimdisi.html` (512'lik ızgarada aynı çizim).
- Tarayıcı sekmesi, PWA ve anlık bildirim: `favicon.ico`, `ikon-192/512`, `apple-touch-icon`, `bildirim-rozeti` (`layout.tsx`, `manifest.ts`, `public/sw.js`).

## Logo değişince

1. `python apps/desktop/ikon/ikon_uret.py`
2. `apps/web/src/lib/icon.ts` içindeki `ICON_VERSION`'ı ve `public/sw.js`'deki `?v=` değerini artır (tarayıcı ve Electron önbelleği eski PNG'yi vermesin; test ikisini karşılaştırır).
3. Açık pencere `.ico` değişince simgesini kendisi yeniler. Kısayollar eski görünürse: `powershell -ExecutionPolicy Bypass -File scripts\refresh-icon-cache.ps1` (ie4uinit -show; Explorer kapanmaz).
