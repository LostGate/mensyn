ALTER TABLE `subscriptions` ADD `period` text DEFAULT 'aylik' NOT NULL;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `active` integer DEFAULT true NOT NULL;
