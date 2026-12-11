# Mensyn — Kurulum ve Güncelleme Kılavuzu

Mensyn, bilgisayarınızda çalışan yapay zekâ ekibidir: siz yazarsınız, ekip işi yapar, sonucu siz onaylarsınız. Bu paket sistemi boş olarak kurar; içinde başka birine ait hafıza, proje ya da hesap bilgisi yoktur.

## Gerekenler

- Windows 10 ya da 11 (64 bit), internet bağlantısı, yaklaşık 3 GB boş disk.
- Bir **Claude hesabı** (claude.ai). Ekip aynı anda birkaç oturum çalıştırdığı için **Claude Max** önerilir; Pro'da kullanım sınırı çabuk dolar.
- Kurulum sırasında bir kez yönetici izni sorulabilir (Node.js kurulurken).

## Kurulum (bir kez)

1. `workspace-kurulum-….zip` dosyasına sağ tıklayın → **Tümünü ayıkla**. (Zip'in içinden çalıştırmayın.)
2. Çıkan klasörde **`KUR.cmd`** dosyasına çift tıklayın. Windows "bilinmeyen yayımcı" uyarısı verirse **Ek bilgi → Yine de çalıştır**.
3. İki soruyu yanıtlayın: kurulum klasörü (Enter = `C:\Workspace`) ve adınız (ekip size bu adla hitap eder).
4. Betik sırasıyla şunları yapar; her adımı ekranda görürsünüz:
   - **Node.js 24**, **Git** ve **Claude Code**'u denetler; eksik olanı sorarak resmi kaynağından kurar.
   - Sistemi `<klasör>\system`'e kopyalar, `<klasör>\projects` ve `<klasör>\data` klasörlerini açar, ilk ayar dosyasını (`data\setup.json`) ve boş profilinizi (`data\owner-profile.md`) yazar.
   - Boş bir port seçer (4100 doluysa sonraki), paketleri indirir ve arayüzü derler (birkaç dakika).
   - Başlat menüsüne **Mensyn** kısayolunu ekler ve "Windows açılınca başlasın mı?" diye sorar.
5. **Giriş yapın:** Yeni bir pencere açılır.
   1. Tema sorusunda Enter'a basın.
   2. Giriş yöntemi olarak **Claude account with subscription** seçin.
   3. Açılan tarayıcıda **kendi Claude hesabınızla** giriş yapıp **Authorize / İzin ver** deyin.
   4. "Bu klasöre güveniyor musunuz?" sorusuna **Yes** deyin.
   5. Claude hazır olunca pencereye `/exit` yazıp Enter'a basın; kurulum kaldığı yerden sürer.
6. Mensyn başlar ve uygulama açılır.

Kurulum bitince "Kurulum tamamlandı" yazar. Yarıda kalırsa (ağ koptu, pencere kapandı) **`KUR.cmd`'yi yeniden çalıştırın**: yapılmış adımlar atlanır, ayarlarınız ve verileriniz ezilmez. Her çalıştırmanın günlüğü `data\logs\setup-<zaman>.log`. Uygulama: Başlat menüsünde **Workspace**. Tarayıcıdan: http://127.0.0.1:4100

## İlk kullanım

- Ana ekrandaki kutuya ne istediğinizi düz Türkçe yazın. Koordinatör işi ekipten birine verir, sonuç gelince haber verir.
- Görünüşü ya da metni değişen işler **Onaylar** sayfasına kart olarak gelir: **Onayla**, **Düzelt** (not yazın) ya da **Reddet**.
- Tercihlerinizi zamanla ekip öğrenir ve profil dosyanıza yazar. İsterseniz `C:\Workspace\data\owner-profile.md` dosyasını Not Defteri ile açıp kendiniz de ekleyebilirsiniz (ne iş yaptığınız, neyi sevdiğiniz, neye onay istediğiniz).
- Projeler `C:\Workspace\projects\<ad>` altında, her biri ayrı bir git deposu olarak durur. Yeni proje: koordinatöre "projeler altında `<ad>` adında boş bir git deposu aç" yazın, sonra arayüzde **+ Yeni proje** ile o klasörü ekleyin.

## Güncelleme

**Güncelleme paketini hazırlayan taraf** (sistemi geliştiren bilgisayar), `C:\Workspace\system` klasöründe tek komut çalıştırır:

```powershell
npm run paket
```

Komut, sistemin son hâlinden kişisel veri içermeyen iki zip üretir ve kişisel iz taraması yapar (iz bulursa zip üretmez):
`C:\Workspace\data\outputs\temiz-kurulum\workspace-guncelleme-<tarih>-<kod>.zip` (ve yeni kurulumlar için `workspace-kurulum-…zip`).

**Güncellemeyi alan taraf:**

1. `workspace-guncelleme-….zip` dosyasını **Tümünü ayıkla** ile çıkarın.
2. **`GUNCELLE.cmd`** dosyasına çift tıklayın.
3. Betik Mensyn'i durdurur, veritabanını yedekler (`C:\Workspace\data\backups\`), yalnız sistem kodunu yeniler, paket listesi değiştiyse paketleri yeniden kurar ve Mensyn'i yeniden başlatır.

Dokunulmayanlar: profiliniz, hafızalar, projeleriniz, `C:\Workspace\veri` içindeki her şey, `.env` ayarları ve Claude girişiniz.
Bir şey ters giderse (paket kurulamazsa ya da sistem açılmazsa) betik kodu ve veritabanını **otomatik olarak önceki sürüme döndürür** ve kırmızı yazıyla bildirir. Ayrıntı: `C:\Workspace\veri\logs\guncelleme-….log`.

Not: Ekibin sizin bilgisayarınızda sistem koduna yaptığı değişiklikler güncellemede yeni sürümle değişir; eski hâlleri git geçmişinde saklı kalır.

## Sorun giderme

| Durum                                       | Ne yapın                                                                                                                |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| "Node.js/Git/Claude kuruldu ama bulunamadı" | Bilgisayarı yeniden başlatıp `KUR.cmd`'yi tekrar çalıştırın.                                                            |
| "zaten kurulu"                              | Sistem kurulu; güncelleme için `GUNCELLE.cmd` kullanın.                                                                 |
| Giriş penceresi kapandı, giriş yapılmadı    | PowerShell'de `cd C:\Workspace; claude` yazın, girişi tamamlayın.                                                       |
| Arayüz açılmıyor                            | `C:\Workspace\sistem\scripts\start.ps1`'e sağ tıklayıp **PowerShell ile çalıştır**; günlükler `C:\Workspace\veri\logs`. |
| Kapatmak                                    | `C:\Workspace\sistem\scripts\stop.ps1` (sağ tık → PowerShell ile çalıştır).                                             |
| "ANTHROPIC_API_KEY tanımlı" uyarısı         | Mensyn abonelik girişiyle çalışır; bu ortam değişkenini kaldırın.                                                       |

## Kaldırma

1. `stop.ps1` ile kapatın; otomatik başlatma açıksa `scripts\autostart.ps1 -Kaldir`, kısayol için `scripts\desktop-shortcut.ps1 -Kaldir`.
2. `C:\Workspace` klasörünü silin (projeleriniz de içindedir; önce yedekleyin).
