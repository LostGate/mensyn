CREATE TABLE `queue_items` (
	`id` text PRIMARY KEY NOT NULL,
	`no` integer NOT NULL,
	`text` text NOT NULL,
	`project_id` text,
	`position` real NOT NULL,
	`status` text DEFAULT 'bekliyor' NOT NULL,
	`summary` text,
	`created_at` text NOT NULL,
	`started_at` text,
	`finished_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `queue_items_no_unique` ON `queue_items` (`no`);--> statement-breakpoint
CREATE INDEX `queue_items_status_idx` ON `queue_items` (`status`,`position`);
