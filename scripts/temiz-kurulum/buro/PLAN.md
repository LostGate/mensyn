# Mensyn Büro sürümü — plan

Hedef: Excel ağırlıklı büro işi (şirket içi numaralandırma, tablolar, kurumsal Excel/Word/PDF raporları) için sade bir kurulum. Ajan SAP'ye erişmez; veri Excel dosyalarıyla gelir. Paket temiz kurulumdan türetilir (`npm run paket -- --tur buro`); canlı sistem değişmez.

## Kararlar

| Konu         | Karar                                                                                                                           | Gerekçe                                                                                                                                                                                                                                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Roller       | Koordinatör + 2 asistan (`calisan1`, `calisan2`, görünen ad "Asistan 1/2")                                                      | Büro işi çoğunlukla sıralı; iki bağımsız iş (ör. rapor + liste) aynı anda yeter. Altı terminal ekranı kalabalıklaştırır ve abonelik kullanımını hızla tüketir.                                                                                                                                              |
| İstemler     | `buro/istemler/` (ortak, koordinatör, asistan; iş türleri `excel`, `rapor`, `genel`, `betik`)                                   | Asistanlar genel amaçlı (2026-10-19): büro işinin yanında kişisel işler, araştırma, yazışma taslağı, plan, basit betik. Silme, para, dışarıya gönderim ve kurulumda önce sorar. Kod, git, çalışma klasörü ve onay kartı dili yok; şirket iş tarifleri (`NASIL.md`), rakam doğrulama, kopyada çalışma aynen. |
| Çıktı        | `<kök>\Raporlar\<yıl>\<konu>\`; Belgeler ve masaüstünde "Raporlar" kısayolu                                                     | Belgeler OneDrive'a yönlenmiş olabilir; gerçek klasör kökte kalır, kullanıcı kısayoldan açar. İstemde `{{raporlar}}` (teamPaths.reports).                                                                                                                                                                   |
| Beceriler    | Yalnız Anthropic'in resmî `document-skills` paketi (xlsx, docx, pdf), kurulumda `claude plugin install` ile                     | Dosyalar zip'e kopyalanmaz (lisans + güncellik); resmî kaynaktan kurulur. Kurulamazsa kılavuzda elle kurma adımı var.                                                                                                                                                                                       |
| Şablonlar    | `veri\referanslar\sablonlar\INDEX.md` boş başlar; asistan rapordan önce bakar, beğenilen raporu "şablon olarak sakla" ile ekler | Yöneticinin şablonları sonra gelecek; kılavuzda ekleme anlatıldı.                                                                                                                                                                                                                                           |
| Güncelleme   | Paket kökünde ve sistemde `TUR.txt` (`tam` / `buro`); `update.ps1` türler farklıysa hiçbir şeyi değiştirmeden durur             | Büro kurulumuna yanlışlıkla tam paket uygulanmasın; büro güncelleme zip'i aynı dönüşümle üretilir, sürüm korunur.                                                                                                                                                                                           |
| Kişisel veri | Büro istemleri ve şablonlar da temiz kurulum taramasından geçer                                                                 | Tarama temiz (640 dosya, 2026-10-19).                                                                                                                                                                                                                                                                       |

## Yapıldı (iskelet)

- `buro/convert.mjs`: ekip 2 asistan, eski uzman adları kapalı, büro istemleri ve iş türleri; her kural eşleşmeyi doğrular. Test: `buro/convert.test.mjs` (kaynakla eşleşme, istemlerde kod/git dili yok, yer tutucular eksiksiz).
- `pack.mjs --tur buro`: `workspace-buro-kurulum/guncelleme-<sürüm>.zip`, büro kılavuzu, şablon dizini, `TUR.txt`.
- `install.ps1`: büroda Raporlar klasörü + kısayollar, şablon dizini, belge becerileri kurulumu. `update.ps1`: tür koruması.
- `buro/KILAVUZ.md`: kurulum, kullanım, şablon ekleme, güncelleme.

## Sonraki adımlar (sırayla)

1. **Arayüz dili:** web arayüzünde kod/git terimleri (Onaylar sayfası, "dal", "worktree", güncelleme ekranı, proje = git deposu) büro sürümünde gizlensin ya da sadeleşsin. Öneri: `apps/web/src/lib/metinler.ts`'e dönüşüm kuralı + Onaylar ve proje ekleme ekranlarını büroda menüden kaldırma (dönüşümde bayrak). Elektron'da 1366×768 ve 1920×1080'de 2 terminalli düzen kontrol edilmeli.
2. **Profil şablonu:** `yonetici-profili.md` büro sürümü (rapor üslubu, şirket numara biçimi, kurumsal renkler, yazı tipi, onay isteği).
3. **Model:** asistanlar Opus; kullanım sınırı sorun olursa Sonnet'e çekilebilir (karar Yöneticinin).
4. **Ad seçimi:** "Asistan 1/2" geçici; Yönetici isterse başka ad.
5. **Boş klasörde tam kurulum denemesi:** `install.ps1 -Kok D:\deneme\Buro -BaslatmaYok -GirisYok -KisayolYok` (npm ci dahil) + `update.ps1` tür koruması denemesi. Bu iskelette yalnız sözdizimi ve paket içeriği doğrulandı.
6. **Onay kartı / kuyruk / canlı güncelleme:** büroda kapalı ya da gizli (koordinatör istemi zaten kullanmıyor; sistem bildirimleri büroda sadeleşmeli).
