CREATE TABLE `memory_proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`task_id` text NOT NULL,
	`file` text NOT NULL,
	`op` text NOT NULL,
	`text` text NOT NULL,
	`old` text,
	`role` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `memory_proposals_task_idx` ON `memory_proposals` (`task_id`);
