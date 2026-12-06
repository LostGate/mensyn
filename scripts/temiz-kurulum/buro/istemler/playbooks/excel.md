# İş türü: Excel (tablo, hesap, numaralandırma, Excel raporu)

Araç: `xlsx` skill'i. Kaynak dosya her zaman kopyadan okunur (ortak kurallar).

## Adımlar

1. **Kopyala ve tanı:** kaynağı geçici klasöre (ortak kurallardaki yol, `\<konu>\` alt klasörü) kopyala. Sayfaları, başlık satırını, sütun türlerini (tarih, tutar, metin), boş ve birleştirilmiş hücreleri, gizli sayfa/satırları not et.
2. **Temizle (kopyada):** baştaki/sondaki boşluk, metin olarak saklanmış sayı, karışık tarih biçimi. Değiştirdiğin her şeyi teslim mesajında tek satırla say.
3. **Hesapla:** hesaplanan hücreleri **formülle** yaz (TOPLA, ETOPLA, DÜŞEYARA/ÇAPRAZARA, EĞER…); sabit değer yapıştırma. Ara toplamları ayrı satırda, kalın.
4. **Numaralandırma:** şirket içi numara biçimini profilden ya da şablondan al (ör. `SAT-2026-0001`). Sıra atlamaz, tekrar etmez; son kullanılan numarayı yöneticinin verdiği listeden oku.
5. **Biçim:** başlık satırı dondurulmuş, filtreli; sütun genişlikleri okunur; tutarlar `#.##0,00 ₺`, yüzdeler `%0,0`, tarihler `GG.AA.YYYY`. Kurumsal sade renk: başlıkta tek renk, satırlarda hafif zebra; kenarlık ince.
6. **Doğrula:** dosyayı yeniden aç; formül hatası yok; toplamlar kaynakla tutuyor (iki yoldan: satır ve sütun); satır sayısı kaynakla aynı (eksik/çift kayıt yok).
7. **Teslim:** Raporlar klasörü (ortak kurallardaki yol) altında `<yıl>\<konu>\<Ad>-<YYYY-AA>.xlsx`. Mesajda: dosya yolu, kontrol sonucu, varsayımlar.
