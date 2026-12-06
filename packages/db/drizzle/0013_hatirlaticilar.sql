CREATE TABLE `reminders` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`project_id` text,
	`next_at` text NOT NULL,
	`rule` text DEFAULT 'yok' NOT NULL,
	`day` integer,
	`time` text DEFAULT '09:00' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`last_run_at` text,
	`created_at` text NOT NULL
);
