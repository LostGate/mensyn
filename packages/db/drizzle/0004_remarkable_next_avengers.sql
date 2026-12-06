CREATE TABLE `task_commands` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`kind` text NOT NULL,
	`text` text,
	`status` text DEFAULT 'bekliyor' NOT NULL,
	`note` text,
	`created_at` text NOT NULL,
	`applied_at` text,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `task_commands_status_idx` ON `task_commands` (`status`);--> statement-breakpoint
ALTER TABLE `tasks` ADD `resume_status` text;
