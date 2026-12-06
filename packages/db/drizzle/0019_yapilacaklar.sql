CREATE TABLE `yapilacaklar` (
	`id` text PRIMARY KEY NOT NULL,
	`no` integer NOT NULL,
	`baslik` text NOT NULL,
	`not` text,
	`proje` text,
	`tarih` text,
	`sutun` text DEFAULT 'yapilacak' NOT NULL,
	`sira` real NOT NULL,
	`bitti` text,
	`olusturuldu` text NOT NULL,
	`guncellendi` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `yapilacaklar_no_unique` ON `yapilacaklar` (`no`);--> statement-breakpoint
CREATE INDEX `yapilacaklar_sutun_idx` ON `yapilacaklar` (`sutun`,`sira`);
