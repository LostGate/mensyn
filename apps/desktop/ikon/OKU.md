# Mensyn logosu

Fikir (tek cümle): m'yi çizen iki ajan omuz omuza; koordinatör tepede, öteki ajanlar m'nin çevresinde (M3 Açık halka, onay #188, 2026-12-06). Tek çizgi kalınlığı, yuvarlak uçlar, flat; gradyan ve gölge yok. Eski Workspace işaretinin (koordinatör + altı nokta) yerini aldı. v3 (2026-12-08, Yönetici: "M daha tatlı, Apple fontu gibi, renk canlı, noktalar hareketli"): m SF Rounded tipi yuvarlak harf, renk canlandı, uygulama içinde ajanlar süzülür.

## Renkler
| Rol | HEX | Not |
|---|---|---|
| Marka (canlı kil turuncusu) | `#EF6535` | işaret; simgede zemin (üstünde mürekkep işaret). Aynı ton (OKLCH h≈39), doygunluk +0,05; önce `#D97757`. Uygulamanın `--brand` rengi değişmedi. |
| Mürekkep | `#0E0E12` | açık zeminde yazı, koyu zemin |
| Kâğıt | `#F5F5F2` | açık zemin |
| Koyu zeminde yazı | `#F4F4F6` | |

Kontrast: kil / mürekkep 6,0:1; simgede koyu işaret / kil zemin 6,0:1 (sahip seçti; beyaz 3,1:1 olurdu); kil / kâğıt 2,9:1 (açık zeminde işaret logo olarak durur, yanındaki yazı mürekkep). Renk 2026-12-06'da ultramarin #3B5BFF'den değişti. Tek renk sürüm (siyah ya da beyaz) anlamı korur.

## Geometri ve boyutlar
- 1000'lik ızgara: m gövdesi tek çizgi, kalınlık 128, yuvarlak uçlar; saplar x = 140 / 500 / 860, x yüksekliği merkez çizgisi y=350, taban y=880. SF Rounded tipi: sol sap tam boy ve yuvarlak tepeli, kemerler saptan çapraz ayrılır (üstte küçük çentik), omuzlar yumuşak kare, kemer tepesi hafif sağda. Merkez çizgileri `kaynak/dirM.py` `M_PATHS` ve `mensyn-mark.tsx` `BODY` (aynı). Baş ve koordinatör r=78 (başlar x=320/680), yan ajanlar r=60; başlar gövdeden 56 birim uzak. Harf çizimdir, yazı tipi dağıtılmaz (Apple yazı tipleri lisans gereği kullanılmadı).
- Küçük boylar ayrı çizilir: 32/40/48 px kalın çizim, saplar tam piksele oturur (`mensyn-ikon-32/40/48.svg`); 16/20 ve 24 px piksel ızgarası (`ikon_uret.py` `PIXEL16`, `PIXEL24`; 2×2 nokta, 2 px gövde).
- Koruma boşluğu: işaretin çevresinde bir koordinatör noktası çapı. En küçük kullanım: simge 16 px, yatay logo 20 px yükseklik.
- Yatay logo: işaretin alt ucu yazının taban çizgisinde, m gövdesi büyük harf boyuyla bağlı. Dikey logo: işaret yazı genişliğinin yarısı, aralık büyük harfin 0,62'si.

## Yazı
Schibsted Grotesk 500, elle aralık; `y` özel: kancalı kuyruk yerine gövde çizgisini düz sürdüren, düz kesilmiş kuyruk. SIL OFL 1.1 (`SchibstedGrotesk-OFL.txt`). Logo yazısı yola çevrilir, yazı tipi gömülmez.

## Dosyalar
- Ana çizim `deliverables/mensyn-logo-v3/kaynak/final.py` (git dışında; v2 onaylı sürüm olarak yerinde duruyor) → SVG'ler; bu klasöre `mensyn-ikon*.svg` ve `marka/*.svg` olarak kopyalanır.
- `python apps/desktop/ikon/ikon_uret.py` gerisini üretir:
  - `apps/desktop/workspace.ico` (16, 20, 24, 32, 40, 48, 64, 128, 256; pencere, görev çubuğu, masaüstü kısayolu), `apps/web/src/app/favicon.ico` (16/32/48)
  - `apps/web/public/ikon-192.png`, `ikon-512.png` (PWA, maskable güvenli alan içinde), `apple-touch-icon.png` (köşesiz), `bildirim-rozeti.png` (zeminsiz beyaz işaret)
  - `mensyn-ikon-16.svg`, `mensyn-ikon-24.svg` (piksel ızgarası, bakmak için)
  - `marka/`: `isaret-*`, `yazi-*`, `yatay-*`, `dikey-*` (renkli, koyu/açık zeminli, ters, tek renk siyah ve beyaz) SVG + vektör PDF + PNG; `simge-1024.png`

## Kullanıldığı yerler
- Masaüstü ve Başlat menüsü `Mensyn.lnk` → `apps\desktop\workspace.ico` (`scripts/desktop-shortcut.ps1`); Electron penceresi, görev çubuğu ve Windows bildirimi aynı dosya (`main.cjs` `ICON`).
- Yükleme/hata ekranı: `main.cjs` `markSvg()` (işaret; ajanlar süzülür, tepedeki koordinatör ayrıca nabız gibi atar).
- Kenar çubuğu proje listesinde Mensyn projesi (slug `workspace`): `apps/web/src/components/workspace-mark.tsx` (16 px ızgara, `PIXEL16` ile aynı).
- Koordinatör sohbetinin boş hâli (eski ✱ yerine) ve karşılama: `apps/web/src/components/mensyn-mark.tsx`; ajanlar boşta da süzülür (x/y ayrı sürelerle gidip gelir, hafif büyüyüp küçülür, fazlar farklı; `mensyn-suz-x/-y`, `mensyn-nefes`), açılınca kısa giriş, koordinatör çalışırken koordinatörden dışa dalga (`globals.css` `mensyn-*`; azaltılmış harekette durağan). `px={16|24}` piksel ızgarası. Logo girişi ve film dosyaları: `deliverables/mensyn-logo-v2/animasyon/`.
- Tarayıcı sekmesi, PWA ve anlık bildirim: `favicon.ico`, `ikon-192/512`, `apple-touch-icon`, `bildirim-rozeti` (`layout.tsx`, `manifest.ts`, `public/sw.js`).

## Logo değişince
1. `python apps/desktop/ikon/ikon_uret.py`
2. `apps/web/src/lib/icon.ts` içindeki `ICON_VERSION`'ı ve `public/sw.js`'deki `?v=` değerini artır (tarayıcı ve Electron önbelleği eski PNG'yi vermesin; test ikisini karşılaştırır).
3. Açık pencere `.ico` değişince simgesini kendisi yeniler. Kısayollar eski görünürse: `powershell -ExecutionPolicy Bypass -File scripts\refresh-icon-cache.ps1` (ie4uinit -show; Explorer kapanmaz).
