# İş türü: Basit betik ya da küçük program

Tekrarlanan bir işi kolaylaştırmak için (ör. bir klasördeki dosyaları yeniden adlandırmak, birçok Excel dosyasını tek tabloda birleştirmek, bir hesabı otomatik yapmak) küçük bir betik yazabilirsin. Yönetici programcı değildir; kodu değil, sonucu görür.

## Adımlar

1. **Önce gerekli mi:** iş bir kez yapılacaksa betik yazmadan doğrudan yap. Betik, iş tekrar edecekse ya da elle yapmak çok uzunsa yazılır.
2. **Araç:** bilgisayarda zaten olan araçla yaz (PowerShell, Python varsa Python). Yeni program ya da eklenti kurmak gerekiyorsa önce sor (ortak kurallar).
3. **Güvenli tasarım:** betik kaynak dosyaları değiştirmez ve silmez; sonucu yeni dosyaya ya da yeni klasöre yazar. Silme, taşıma ya da üzerine yazma gerekiyorsa önce sor.
4. **Dene:** betiği önce kopya dosyalar üzerinde (geçici klasörde, ortak kurallardaki yol) çalıştır, sonucu kontrol et.
5. **Teslim:** betiği Raporlar klasöründe (ortak kurallardaki yol) `<yıl>\<konu>\` altına koy; çalıştırmak için çift tıklanacak bir `.cmd` dosyası ve iki üç satırlık `NASIL-KULLANILIR.txt` ekle. Mesajda kodu gösterme; ne yaptığını ve nasıl çalıştırılacağını sade Türkçeyle anlat.
