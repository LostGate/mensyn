INSERT INTO `yapilacaklar` (`id`, `no`, `baslik`, `not`, `proje`, `sutun`, `sira`, `olusturuldu`, `guncellendi`)
SELECT lower(hex(randomblob(16))), v.no, v.baslik, v.notu, v.proje, v.sutun, v.no * 1000,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM (
  SELECT 1 AS no, 'Site kararları' AS baslik, NULL AS notu, 'cad-projesi' AS proje, 'yapilacak' AS sutun
  UNION ALL SELECT 2, 'Video verisi', NULL, 'video-projesi', 'yapilacak'
  UNION ALL SELECT 3, 'Ödev', NULL, 'kisisel', 'yapilacak'
  UNION ALL SELECT 4, 'Sürüm 0.6.2', NULL, 'kisisel', 'yapilacak'
  UNION ALL SELECT 5, 'E-posta yanıtı', NULL, 'kisisel', 'yapilacak'
  UNION ALL SELECT 6, 'Parça siparişi', NULL, 'kisisel', 'yapilacak'
  UNION ALL SELECT 7, 'Görseller', NULL, 'kisisel', 'yapilacak'
  UNION ALL SELECT 8, 'Favicon', NULL, 'kisisel', 'yapilacak'
  UNION ALL SELECT 9, 'Özgeçmiş', NULL, 'kisisel', 'yapilacak'
  UNION ALL SELECT 10, 'Kurs kaydı', NULL, 'kisisel', 'yapilacak'
  UNION ALL SELECT 11, 'İtiraz dilekçesi', 'Kurum incelemesi', 'kisisel', 'bekliyor'
) AS v;
