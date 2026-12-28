CREATE TABLE `folders` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`content` text NOT NULL,
	`revised_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `folders_user_id` ON `folders` (`user_id`);--> statement-breakpoint
CREATE TABLE `record_preferences` (
	`user_id` text NOT NULL,
	`record_id` text NOT NULL,
	`folder_id` text,
	`favorite` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`user_id`, `record_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`record_id`) REFERENCES `records`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `record_preferences_record_id` ON `record_preferences` (`record_id`);--> statement-breakpoint
CREATE INDEX `record_preferences_folder_id` ON `record_preferences` (`folder_id`);