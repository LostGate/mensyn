# Mensyn Büro — Kurulum ve Kullanım Kılavuzu

Mensyn Büro, bilgisayarınızda çalışan yapay zekâ asistanıdır: Excel tabloları, şirket içi numaralandırma ve kurumsal raporlar (Excel, Word, PDF) hazırlar; kişisel işlerinizde de yardım eder (araştırma, karşılaştırma, mektup ve e-posta taslağı, plan, belge ve tablo, tekrarlanan işler için küçük araçlar). Siz ne istediğinizi yazarsınız; bir koordinatör işi iki asistandan birine verir, sonuç hazır olunca haber verir. Paket boş kurulur; içinde başka birine ait bilgi yoktur.

## Gerekenler

- Windows 10 ya da 11 (64 bit), internet bağlantısı, yaklaşık 3 GB boş disk.
- Bir **Claude hesabı** (claude.ai). Claude Max önerilir; Pro'da kullanım sınırı çabuk dolar.
- Kurulum sırasında bir kez yönetici izni sorulabilir.

## Kurulum (bir kez)

1. `workspace-buro-kurulum-….zip` dosyasına sağ tıklayın → **Tümünü ayıkla**. (Zip'in içinden çalıştırmayın.)
2. Çıkan klasörde **`KUR.cmd`** dosyasına çift tıklayın. "Bilinmeyen yayımcı" uyarısında **Ek bilgi → Yine de çalıştır**.
3. Adınızı yazın.
4. Betik gerekli programları kurar, sistemi `C:\Workspace` altına kopyalar, **Raporlar** klasörünü açar (Belgeler'de ve masaüstünde kısayolu olur) ve Başlat menüsüne **Mensyn** kısayolunu ekler.
5. **Giriş:** açılan pencerede Enter → **Claude account with subscription** → tarayıcıda kendi hesabınızla giriş → **Yes** → pencereye `/exit` yazıp Enter.
6. **Beceriler:** betik Excel, Word ve PDF becerilerini kendisi kurar. "Beceriler kurulamadı" uyarısı görürseniz PowerShell'de sırayla şunları yazın:
   ```
   claude plugin marketplace add anthropics/skills
   claude plugin install document-skills@anthropic-agent-skills
   ```

## Kullanım

- Ana ekrandaki kutuya düz Türkçe yazın, kaynak dosyanın yerini de söyleyin. Örnek: "Masaüstündeki `Ekim-Satis.xlsx` dosyasından bölge bazında aylık satış raporu hazırla, Word ve PDF olsun."
- Kişisel işler de olur: "Yeni bir yazıcı almak istiyorum, 5.000 ₺ altı üç seçeneği karşılaştır." ya da "Belediyeye su faturası itirazı için kısa bir dilekçe taslağı yaz."
- **Önce size sorulur:** bir şey silinecekse, para harcanacaksa, e-posta ya da mesaj gönderilecekse veya program kurulacaksa asistan önce sizden onay ister. Yazışmaları yalnız taslak olarak hazırlar; göndermek size kalır.
- **Kaynak dosyalarınız değişmez.** Asistan önce kopyasını alır, yalnız kopya üzerinde çalışır.
- **Sonuçlar** `Raporlar\<yıl>\<konu>\` klasörüne gelir (Belgeler'deki **Raporlar** kısayolu).
- Asistan her teslimde rakamları kaynakla karşılaştırır ve formül hatası olmadığını kontrol eder; mesajında bunu bir satırla yazar.
- Veri SAP'den gelecekse önce SAP'den Excel'e aktarın; asistanların SAP'ye erişimi yoktur.
- Tercihlerinizi (rapor üslubu, numara biçimi, renkler) `C:\Workspace\veri\yonetici-profili.md` dosyasına Not Defteri ile yazabilirsiniz; asistanlar her işte okur.

## Rapor şablonları

- Şirketinizin şablonlarını ve beğendiğiniz örnek raporları `C:\Workspace\veri\referanslar\sablonlar\` klasörüne koyun (her biri kendi alt klasöründe) ve aynı klasördeki `INDEX.md` dosyasına tek satır ekleyin: `ad · ne raporu · dosya · tarih`.
- Asistan rapor yapmadan önce bu listeye bakar ve uyan şablonun düzenini kullanır.
- Beğendiğiniz bir rapor için "bunu şablon olarak sakla" demeniz yeter; şablonlar beğendikçe kendiliğinden birikir.
- **Şirket şablon eki:** size ayrıca `buro-sablon-eki.zip` verildiyse (şirketinizin formları ve her biri için adım adım tarif), içindeki `referanslar` klasörünü `C:\Workspace\veri\` içine ayıklayın ve var olan dosyaların üzerine yazılmasına izin verin. Bu ek kuruluma ve güncellemeye girmez; yalnız sizin bilgisayarınızda durur.

## Güncelleme

1. Size gönderilen `workspace-buro-guncelleme-….zip` dosyasını ayıklayın, **`GUNCELLE.cmd`** dosyasına çift tıklayın.
2. Yalnız sistem değişir; raporlarınız, şablonlarınız, profiliniz ve ayarlarınız olduğu gibi kalır. Hata olursa sistem önceki hâline döner.
3. Yanlışlıkla tam sürüm güncelleme paketi açarsanız betik uyarır ve hiçbir şeyi değiştirmez.

## Sorun olursa

- Uygulama açılmıyorsa: Başlat menüsünden **Mensyn**'i yeniden açın; olmazsa bilgisayarı yeniden başlatın.
- Günlükler: `C:\Workspace\veri\logs`.
