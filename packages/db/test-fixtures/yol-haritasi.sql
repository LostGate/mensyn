INSERT INTO `yol_hedefleri` (`proje`, `hedef`, `guncellendi`) VALUES ('robot-projesi', 'robot-projesi için örnek hedef', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('robot-projesi:1', 'robot-projesi', 1, 'Aşama 1', 'Aşama 1 ölçütü', 'yonetici', 'bitti');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:1.1', 'robot-projesi:1', 1, 'Madde 1.1', 1, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:1.2', 'robot-projesi:1', 2, 'Madde 1.2', 1, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:1.3', 'robot-projesi:1', 3, 'Madde 1.3', 1, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('robot-projesi:2', 'robot-projesi', 2, 'Aşama 2', NULL, 'ekip', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:2.1', 'robot-projesi:2', 1, 'Madde 2.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:2.2', 'robot-projesi:2', 2, 'Madde 2.2', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:2.3', 'robot-projesi:2', 3, 'Madde 2.3', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('robot-projesi:3', 'robot-projesi', 3, 'Aşama 3', 'Aşama 3 ölçütü', 'ekip', 'suruyor');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:3.1', 'robot-projesi:3', 1, 'Madde 3.1', 1, '2026-11-29T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:3.2', 'robot-projesi:3', 2, 'Madde 3.2', 1, '2026-11-30T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:3.3', 'robot-projesi:3', 3, 'Madde 3.3', 1, '2026-11-29T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:3.4', 'robot-projesi:3', 4, 'Madde 3.4', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('robot-projesi:4', 'robot-projesi', 4, 'Aşama 4', NULL, 'yonetici', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:4.1', 'robot-projesi:4', 1, 'Madde 4.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:4.2', 'robot-projesi:4', 2, 'Madde 4.2', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:4.3', 'robot-projesi:4', 3, 'Madde 4.3', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('robot-projesi:5', 'robot-projesi', 5, 'Aşama 5', NULL, 'ekip', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:5.1', 'robot-projesi:5', 1, 'Madde 5.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:5.2', 'robot-projesi:5', 2, 'Madde 5.2', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:5.3', 'robot-projesi:5', 3, 'Madde 5.3', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('robot-projesi:6', 'robot-projesi', 6, 'Aşama 6', NULL, 'ekip', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:6.1', 'robot-projesi:6', 1, 'Madde 6.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:6.2', 'robot-projesi:6', 2, 'Madde 6.2', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('robot-projesi:6.3', 'robot-projesi:6', 3, 'Madde 6.3', 0, NULL);
--> statement-breakpoint
INSERT INTO `yol_kayitlari` (`id`, `proje`, `tur`, `metin`, `kaynak`, `olusturuldu`) VALUES ('robot-projesi:k1', 'robot-projesi', 'takildi', 'Örnek kayıt k1', 'durum.md', '2026-11-16T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `yol_kayitlari` (`id`, `proje`, `tur`, `metin`, `kaynak`, `olusturuldu`) VALUES ('robot-projesi:k2', 'robot-projesi', 'karar', 'Örnek kayıt k2', 'durum.md', '2026-11-29T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `yol_hedefleri` (`proje`, `hedef`, `guncellendi`) VALUES ('workspace', 'workspace için örnek hedef', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('workspace:1', 'workspace', 1, 'Aşama 1', NULL, 'ekip', 'bitti');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:1.1', 'workspace:1', 1, 'Madde 1.1', 1, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:1.2', 'workspace:1', 2, 'Madde 1.2', 1, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:1.3', 'workspace:1', 3, 'Madde 1.3', 1, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('workspace:2', 'workspace', 2, 'Aşama 2', NULL, 'ekip', 'bitti');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:2.1', 'workspace:2', 1, 'Madde 2.1', 1, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:2.2', 'workspace:2', 2, 'Madde 2.2', 1, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:2.3', 'workspace:2', 3, 'Madde 2.3', 1, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('workspace:3', 'workspace', 3, 'Aşama 3', NULL, 'ekip', 'bitti');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:3.1', 'workspace:3', 1, 'Madde 3.1', 1, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:3.2', 'workspace:3', 2, 'Madde 3.2', 1, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('workspace:4', 'workspace', 4, 'Aşama 4', NULL, 'ekip', 'suruyor');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:4.1', 'workspace:4', 1, 'Madde 4.1', 1, '2026-12-02T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:4.2', 'workspace:4', 2, 'Madde 4.2', 1, '2026-12-02T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:4.3', 'workspace:4', 3, 'Madde 4.3', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:4.4', 'workspace:4', 4, 'Madde 4.4', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:4.5', 'workspace:4', 5, 'Madde 4.5', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('workspace:5', 'workspace', 5, 'Aşama 5', NULL, 'ekip', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:5.1', 'workspace:5', 1, 'Madde 5.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:5.2', 'workspace:5', 2, 'Madde 5.2', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('workspace:6', 'workspace', 6, 'Aşama 6', NULL, 'ekip', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:6.1', 'workspace:6', 1, 'Madde 6.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('workspace:6.2', 'workspace:6', 2, 'Madde 6.2', 0, NULL);
--> statement-breakpoint
INSERT INTO `yol_kayitlari` (`id`, `proje`, `tur`, `metin`, `kaynak`, `olusturuldu`) VALUES ('workspace:k1', 'workspace', 'takildi', 'Örnek kayıt k1', 'durum.md', '2026-12-02T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `yol_kayitlari` (`id`, `proje`, `tur`, `metin`, `kaynak`, `olusturuldu`) VALUES ('workspace:k2', 'workspace', 'karar', 'Örnek kayıt k2', 'durum.md', '2026-11-30T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `yol_hedefleri` (`proje`, `hedef`, `guncellendi`) VALUES ('video-projesi', 'video-projesi için örnek hedef', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('video-projesi:1', 'video-projesi', 1, 'Aşama 1', NULL, 'ekip', 'bitti');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('video-projesi:1.1', 'video-projesi:1', 1, 'Madde 1.1', 1, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('video-projesi:1.2', 'video-projesi:1', 2, 'Madde 1.2', 1, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('video-projesi:2', 'video-projesi', 2, 'Aşama 2', NULL, 'ekip', 'bitti');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('video-projesi:2.1', 'video-projesi:2', 1, 'Madde 2.1', 1, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('video-projesi:2.2', 'video-projesi:2', 2, 'Madde 2.2', 1, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('video-projesi:2.3', 'video-projesi:2', 3, 'Madde 2.3', 1, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('video-projesi:3', 'video-projesi', 3, 'Aşama 3', NULL, 'ekip', 'suruyor');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('video-projesi:3.1', 'video-projesi:3', 1, 'Madde 3.1', 1, '2026-11-24T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('video-projesi:3.2', 'video-projesi:3', 2, 'Madde 3.2', 1, '2026-11-24T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('video-projesi:3.3', 'video-projesi:3', 3, 'Madde 3.3', 1, '2026-11-25T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('video-projesi:3.4', 'video-projesi:3', 4, 'Madde 3.4', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('video-projesi:3.5', 'video-projesi:3', 5, 'Madde 3.5', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('video-projesi:4', 'video-projesi', 4, 'Aşama 4', NULL, 'ekip', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('video-projesi:4.1', 'video-projesi:4', 1, 'Madde 4.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('video-projesi:4.2', 'video-projesi:4', 2, 'Madde 4.2', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('video-projesi:5', 'video-projesi', 5, 'Aşama 5', NULL, 'ekip', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('video-projesi:5.1', 'video-projesi:5', 1, 'Madde 5.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('video-projesi:5.2', 'video-projesi:5', 2, 'Madde 5.2', 0, NULL);
--> statement-breakpoint
INSERT INTO `yol_kayitlari` (`id`, `proje`, `tur`, `metin`, `kaynak`, `olusturuldu`) VALUES ('video-projesi:k1', 'video-projesi', 'takildi', 'Örnek kayıt k1', 'durum.md', '2026-12-02T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `yol_kayitlari` (`id`, `proje`, `tur`, `metin`, `kaynak`, `olusturuldu`) VALUES ('video-projesi:k2', 'video-projesi', 'karar', 'Örnek kayıt k2', 'durum.md', '2026-11-25T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `yol_hedefleri` (`proje`, `hedef`, `guncellendi`) VALUES ('magaza-projesi', 'magaza-projesi için örnek hedef', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('magaza-projesi:1', 'magaza-projesi', 1, 'Aşama 1', NULL, 'ekip', 'bitti');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('magaza-projesi:1.1', 'magaza-projesi:1', 1, 'Madde 1.1', 1, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('magaza-projesi:1.2', 'magaza-projesi:1', 2, 'Madde 1.2', 1, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('magaza-projesi:1.3', 'magaza-projesi:1', 3, 'Madde 1.3', 1, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('magaza-projesi:2', 'magaza-projesi', 2, 'Aşama 2', NULL, 'ekip', 'suruyor');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('magaza-projesi:2.1', 'magaza-projesi:2', 1, 'Madde 2.1', 1, '2026-11-20T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('magaza-projesi:2.2', 'magaza-projesi:2', 2, 'Madde 2.2', 1, '2026-11-25T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('magaza-projesi:2.3', 'magaza-projesi:2', 3, 'Madde 2.3', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('magaza-projesi:2.4', 'magaza-projesi:2', 4, 'Madde 2.4', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('magaza-projesi:3', 'magaza-projesi', 3, 'Aşama 3', NULL, 'ekip', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('magaza-projesi:3.1', 'magaza-projesi:3', 1, 'Madde 3.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('magaza-projesi:3.2', 'magaza-projesi:3', 2, 'Madde 3.2', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('magaza-projesi:3.3', 'magaza-projesi:3', 3, 'Madde 3.3', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('magaza-projesi:4', 'magaza-projesi', 4, 'Aşama 4', NULL, 'ekip', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('magaza-projesi:4.1', 'magaza-projesi:4', 1, 'Madde 4.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('magaza-projesi:4.2', 'magaza-projesi:4', 2, 'Madde 4.2', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('magaza-projesi:4.3', 'magaza-projesi:4', 3, 'Madde 4.3', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('magaza-projesi:5', 'magaza-projesi', 5, 'Aşama 5', NULL, 'ekip', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('magaza-projesi:5.1', 'magaza-projesi:5', 1, 'Madde 5.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `yol_kayitlari` (`id`, `proje`, `tur`, `metin`, `kaynak`, `olusturuldu`) VALUES ('magaza-projesi:k1', 'magaza-projesi', 'takildi', 'Örnek kayıt k1', 'durum.md', '2026-11-23T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `yol_kayitlari` (`id`, `proje`, `tur`, `metin`, `kaynak`, `olusturuldu`) VALUES ('magaza-projesi:k2', 'magaza-projesi', 'karar', 'Örnek kayıt k2', 'durum.md', '2026-11-30T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `yol_hedefleri` (`proje`, `hedef`, `guncellendi`) VALUES ('makine-projesi', 'makine-projesi için örnek hedef', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('makine-projesi:1', 'makine-projesi', 1, 'Aşama 1', NULL, 'ekip', 'bitti');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('makine-projesi:1.1', 'makine-projesi:1', 1, 'Madde 1.1', 1, '2026-11-26T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('makine-projesi:2', 'makine-projesi', 2, 'Aşama 2', NULL, 'ekip', 'suruyor');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('makine-projesi:2.1', 'makine-projesi:2', 1, 'Madde 2.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('makine-projesi:2.2', 'makine-projesi:2', 2, 'Madde 2.2', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('makine-projesi:3', 'makine-projesi', 3, 'Aşama 3', NULL, 'ekip', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('makine-projesi:3.1', 'makine-projesi:3', 1, 'Madde 3.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `yol_kayitlari` (`id`, `proje`, `tur`, `metin`, `kaynak`, `olusturuldu`) VALUES ('makine-projesi:k1', 'makine-projesi', 'karar', 'Örnek kayıt k1', 'durum.md', '2026-11-26T09:00:00.000Z');
--> statement-breakpoint
INSERT INTO `yol_hedefleri` (`proje`, `hedef`, `guncellendi`) VALUES ('optimizasyon', 'optimizasyon için örnek hedef', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('optimizasyon:1', 'optimizasyon', 1, 'Aşama 1', NULL, 'ekip', 'suruyor');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('optimizasyon:1.1', 'optimizasyon:1', 1, 'Madde 1.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('optimizasyon:2', 'optimizasyon', 2, 'Aşama 2', NULL, 'ekip', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('optimizasyon:2.1', 'optimizasyon:2', 1, 'Madde 2.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('optimizasyon:3', 'optimizasyon', 3, 'Aşama 3', NULL, 'ekip', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('optimizasyon:3.1', 'optimizasyon:3', 1, 'Madde 3.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `asamalar` (`id`, `proje`, `sira`, `ad`, `olcut`, `sahip`, `durum`) VALUES ('optimizasyon:4', 'optimizasyon', 4, 'Aşama 4', NULL, 'ekip', 'sirada');
--> statement-breakpoint
INSERT INTO `asama_maddeleri` (`id`, `asama`, `sira`, `metin`, `kapali`, `bitti`) VALUES ('optimizasyon:4.1', 'optimizasyon:4', 1, 'Madde 4.1', 0, NULL);
--> statement-breakpoint
INSERT INTO `yol_kayitlari` (`id`, `proje`, `tur`, `metin`, `kaynak`, `olusturuldu`) VALUES ('optimizasyon:k1', 'optimizasyon', 'karar', 'Örnek kayıt k1', 'durum.md', '2026-12-01T09:00:00.000Z');
