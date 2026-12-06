CREATE TABLE `asama_maddeleri` (
	`id` text PRIMARY KEY NOT NULL,
	`asama` text NOT NULL,
	`sira` integer NOT NULL,
	`metin` text NOT NULL,
	`kapali` integer DEFAULT 0 NOT NULL,
	`bitti` text,
	`is_no` integer
);
--> statement-breakpoint
CREATE INDEX `asama_maddeleri_asama_idx` ON `asama_maddeleri` (`asama`,`sira`);--> statement-breakpoint
CREATE TABLE `asamalar` (
	`id` text PRIMARY KEY NOT NULL,
	`proje` text NOT NULL,
	`sira` integer NOT NULL,
	`ad` text NOT NULL,
	`olcut` text,
	`sahip` text DEFAULT 'ekip' NOT NULL,
	`durum` text DEFAULT 'sirada' NOT NULL,
	`basladi` text,
	`bitti` text,
	`son_hareket` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `asamalar_proje_sira_unique` ON `asamalar` (`proje`,`sira`);--> statement-breakpoint
CREATE TABLE `yol_hedefleri` (
	`proje` text PRIMARY KEY NOT NULL,
	`hedef` text NOT NULL,
	`onaylandi` text,
	`guncellendi` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `yol_kayitlari` (
	`id` text PRIMARY KEY NOT NULL,
	`proje` text NOT NULL,
	`asama_sira` integer,
	`tur` text NOT NULL,
	`metin` text NOT NULL,
	`kaynak` text,
	`olusturuldu` text NOT NULL,
	`kapandi` text
);
