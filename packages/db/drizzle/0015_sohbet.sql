CREATE TABLE `sohbet_ogeleri` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`oge_id` text NOT NULL,
	`zaman` text NOT NULL,
	`tur` text NOT NULL,
	`veri` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sohbet_ogeleri_oge_id_unique` ON `sohbet_ogeleri` (`oge_id`);--> statement-breakpoint
CREATE INDEX `sohbet_ogeleri_zaman_idx` ON `sohbet_ogeleri` (`zaman`);
