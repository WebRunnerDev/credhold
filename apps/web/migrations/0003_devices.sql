CREATE TABLE `devices` (
	`user_id` text NOT NULL,
	`identifier` text NOT NULL,
	`name` text NOT NULL,
	`type` integer NOT NULL,
	`session_id` text NOT NULL,
	`security_stamp` text NOT NULL,
	`refresh_token_hash` text NOT NULL,
	`refresh_token_expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`last_active_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `identifier`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `devices_refresh_token_hash_unique` ON `devices` (`refresh_token_hash`);--> statement-breakpoint
ALTER TABLE `users` ADD `security_stamp` text DEFAULT '' NOT NULL;