-- Türkçe tablo, sütun ve indeks adları İngilizceye (2026-12-04, alan 10).
-- Yalnız ad değişir; veri olduğu gibi kalır. Geri dönüş: drizzle/down/0021_english_names.sql
DROP INDEX IF EXISTS `sohbet_ogeleri_oge_id_unique`;--> statement-breakpoint
DROP INDEX IF EXISTS `sohbet_ogeleri_zaman_idx`;--> statement-breakpoint
DROP INDEX IF EXISTS `sohbet_ogeleri_proje_idx`;--> statement-breakpoint
ALTER TABLE `sohbet_ogeleri` RENAME TO `chat_items`;--> statement-breakpoint
ALTER TABLE `chat_items` RENAME COLUMN `oge_id` TO `item_id`;--> statement-breakpoint
ALTER TABLE `chat_items` RENAME COLUMN `zaman` TO `at`;--> statement-breakpoint
ALTER TABLE `chat_items` RENAME COLUMN `tur` TO `kind`;--> statement-breakpoint
ALTER TABLE `chat_items` RENAME COLUMN `veri` TO `data`;--> statement-breakpoint
ALTER TABLE `chat_items` RENAME COLUMN `proje` TO `project`;--> statement-breakpoint
CREATE UNIQUE INDEX `chat_items_item_id_unique` ON `chat_items` (`item_id`);--> statement-breakpoint
CREATE INDEX `chat_items_at_idx` ON `chat_items` (`at`);--> statement-breakpoint
CREATE INDEX `chat_items_project_idx` ON `chat_items` (`project`,`seq`);--> statement-breakpoint
DROP INDEX IF EXISTS `onay_kartlari_no_unique`;--> statement-breakpoint
DROP INDEX IF EXISTS `onay_kartlari_durum_idx`;--> statement-breakpoint
ALTER TABLE `onay_kartlari` RENAME TO `approval_cards`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `baslik` TO `title`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `ozet` TO `summary`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `proje` TO `project`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `onizleme` TO `preview`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `once` TO `before_image`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `gorseller` TO `images`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `teknik` TO `technical`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `gerekce` TO `rationale`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `alternatifler` TO `alternatives`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `eylem` TO `action`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `rol` TO `role`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `dal` TO `branch`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `yayin_komutu` TO `publish_command`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `durum` TO `status`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `karar` TO `decision`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `not` TO `note`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `sonuc` TO `result`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `olusturuldu` TO `created_at`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `karar_zamani` TO `decided_at`;--> statement-breakpoint
ALTER TABLE `approval_cards` RENAME COLUMN `islendi` TO `processed_at`;--> statement-breakpoint
CREATE UNIQUE INDEX `approval_cards_no_unique` ON `approval_cards` (`no`);--> statement-breakpoint
CREATE INDEX `approval_cards_status_idx` ON `approval_cards` (`status`,`no`);--> statement-breakpoint
DROP INDEX IF EXISTS `yapilacaklar_no_unique`;--> statement-breakpoint
DROP INDEX IF EXISTS `yapilacaklar_sutun_idx`;--> statement-breakpoint
ALTER TABLE `yapilacaklar` RENAME TO `todos`;--> statement-breakpoint
ALTER TABLE `todos` RENAME COLUMN `baslik` TO `title`;--> statement-breakpoint
ALTER TABLE `todos` RENAME COLUMN `not` TO `note`;--> statement-breakpoint
ALTER TABLE `todos` RENAME COLUMN `proje` TO `project`;--> statement-breakpoint
ALTER TABLE `todos` RENAME COLUMN `tarih` TO `date`;--> statement-breakpoint
ALTER TABLE `todos` RENAME COLUMN `sutun` TO `board_column`;--> statement-breakpoint
ALTER TABLE `todos` RENAME COLUMN `sira` TO `position`;--> statement-breakpoint
ALTER TABLE `todos` RENAME COLUMN `bitti` TO `done_at`;--> statement-breakpoint
ALTER TABLE `todos` RENAME COLUMN `olusturuldu` TO `created_at`;--> statement-breakpoint
ALTER TABLE `todos` RENAME COLUMN `guncellendi` TO `updated_at`;--> statement-breakpoint
CREATE UNIQUE INDEX `todos_no_unique` ON `todos` (`no`);--> statement-breakpoint
CREATE INDEX `todos_column_idx` ON `todos` (`board_column`,`position`);--> statement-breakpoint
ALTER TABLE `yol_hedefleri` RENAME TO `roadmap_goals`;--> statement-breakpoint
ALTER TABLE `roadmap_goals` RENAME COLUMN `proje` TO `project`;--> statement-breakpoint
ALTER TABLE `roadmap_goals` RENAME COLUMN `hedef` TO `goal`;--> statement-breakpoint
ALTER TABLE `roadmap_goals` RENAME COLUMN `onaylandi` TO `approved_at`;--> statement-breakpoint
ALTER TABLE `roadmap_goals` RENAME COLUMN `guncellendi` TO `updated_at`;--> statement-breakpoint
DROP INDEX IF EXISTS `asamalar_proje_sira_unique`;--> statement-breakpoint
ALTER TABLE `asamalar` RENAME TO `roadmap_stages`;--> statement-breakpoint
ALTER TABLE `roadmap_stages` RENAME COLUMN `proje` TO `project`;--> statement-breakpoint
ALTER TABLE `roadmap_stages` RENAME COLUMN `sira` TO `position`;--> statement-breakpoint
ALTER TABLE `roadmap_stages` RENAME COLUMN `ad` TO `name`;--> statement-breakpoint
ALTER TABLE `roadmap_stages` RENAME COLUMN `olcut` TO `criterion`;--> statement-breakpoint
ALTER TABLE `roadmap_stages` RENAME COLUMN `sahip` TO `owner`;--> statement-breakpoint
ALTER TABLE `roadmap_stages` RENAME COLUMN `durum` TO `status`;--> statement-breakpoint
ALTER TABLE `roadmap_stages` RENAME COLUMN `basladi` TO `started_at`;--> statement-breakpoint
ALTER TABLE `roadmap_stages` RENAME COLUMN `bitti` TO `done_at`;--> statement-breakpoint
ALTER TABLE `roadmap_stages` RENAME COLUMN `son_hareket` TO `last_activity_at`;--> statement-breakpoint
CREATE UNIQUE INDEX `roadmap_stages_project_position_unique` ON `roadmap_stages` (`project`,`position`);--> statement-breakpoint
DROP INDEX IF EXISTS `asama_maddeleri_asama_idx`;--> statement-breakpoint
ALTER TABLE `asama_maddeleri` RENAME TO `roadmap_stage_items`;--> statement-breakpoint
ALTER TABLE `roadmap_stage_items` RENAME COLUMN `asama` TO `stage`;--> statement-breakpoint
ALTER TABLE `roadmap_stage_items` RENAME COLUMN `sira` TO `position`;--> statement-breakpoint
ALTER TABLE `roadmap_stage_items` RENAME COLUMN `metin` TO `text`;--> statement-breakpoint
ALTER TABLE `roadmap_stage_items` RENAME COLUMN `kapali` TO `closed`;--> statement-breakpoint
ALTER TABLE `roadmap_stage_items` RENAME COLUMN `bitti` TO `done_at`;--> statement-breakpoint
ALTER TABLE `roadmap_stage_items` RENAME COLUMN `is_no` TO `task_no`;--> statement-breakpoint
CREATE INDEX `roadmap_stage_items_stage_idx` ON `roadmap_stage_items` (`stage`,`position`);--> statement-breakpoint
ALTER TABLE `yol_kayitlari` RENAME TO `roadmap_records`;--> statement-breakpoint
ALTER TABLE `roadmap_records` RENAME COLUMN `proje` TO `project`;--> statement-breakpoint
ALTER TABLE `roadmap_records` RENAME COLUMN `asama_sira` TO `stage_position`;--> statement-breakpoint
ALTER TABLE `roadmap_records` RENAME COLUMN `tur` TO `kind`;--> statement-breakpoint
ALTER TABLE `roadmap_records` RENAME COLUMN `metin` TO `text`;--> statement-breakpoint
ALTER TABLE `roadmap_records` RENAME COLUMN `kaynak` TO `source`;--> statement-breakpoint
ALTER TABLE `roadmap_records` RENAME COLUMN `olusturuldu` TO `created_at`;--> statement-breakpoint
ALTER TABLE `roadmap_records` RENAME COLUMN `kapandi` TO `closed_at`;
