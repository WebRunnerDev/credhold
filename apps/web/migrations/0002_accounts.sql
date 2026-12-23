CREATE TABLE `email_allowlist` (
	`email` text PRIMARY KEY NOT NULL,
	CONSTRAINT "email_normalized" CHECK("email_allowlist"."email" = lower(trim("email_allowlist"."email")))
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text,
	`master_password_hint` text,
	`password_hash` text NOT NULL,
	`password_salt` text NOT NULL,
	`password_hash_algorithm` text NOT NULL,
	`password_hash_iterations` integer NOT NULL,
	`master_password_unlock` text NOT NULL,
	`account_keys` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);