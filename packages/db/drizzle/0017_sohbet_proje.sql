ALTER TABLE `sohbet_ogeleri` ADD `proje` text;--> statement-breakpoint
CREATE INDEX `sohbet_ogeleri_proje_idx` ON `sohbet_ogeleri` (`proje`,`seq`);
