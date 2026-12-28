CREATE TABLE `records` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`type` integer NOT NULL,
	`content` text NOT NULL,
	`created_at` integer NOT NULL,
	`revised_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `records_user_id` ON `records` (`user_id`);