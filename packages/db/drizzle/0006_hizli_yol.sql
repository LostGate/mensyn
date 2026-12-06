ALTER TABLE `tasks` ADD `fast_path` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `fast_path_exit_reason` text;
