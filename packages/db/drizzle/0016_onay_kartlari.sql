CREATE TABLE `onay_kartlari` (
	`id` text PRIMARY KEY NOT NULL,
	`no` integer NOT NULL,
	`baslik` text NOT NULL,
	`ozet` text NOT NULL,
	`proje` text,
	`onizleme` text,
	`gerekce` text,
	`alternatifler` text DEFAULT '[]' NOT NULL,
	`risk` integer DEFAULT 1 NOT NULL,
	`eylem` text DEFAULT 'birlestir' NOT NULL,
	`rol` text,
	`dal` text,
	`commit` text,
	`worktree` text,
	`yayin_komutu` text,
	`durum` text DEFAULT 'bekliyor' NOT NULL,
	`karar` text,
	`not` text,
	`sonuc` text,
	`olusturuldu` text NOT NULL,
	`karar_zamani` text,
	`islendi` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `onay_kartlari_no_unique` ON `onay_kartlari` (`no`);--> statement-breakpoint
CREATE INDEX `onay_kartlari_durum_idx` ON `onay_kartlari` (`durum`,`no`);
