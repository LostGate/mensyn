CREATE TABLE `chat_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` text NOT NULL,
	`role` text NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`actions` text DEFAULT '[]' NOT NULL,
	`project_id` text,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `chat_messages_status_idx` ON `chat_messages` (`status`);--> statement-breakpoint
CREATE INDEX `chat_messages_updated_idx` ON `chat_messages` (`updated_at`);
