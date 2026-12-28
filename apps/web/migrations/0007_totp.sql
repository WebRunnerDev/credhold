ALTER TABLE `devices` ADD `remember_token_hash` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `remember_token_expires_at` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `totp_secret` text;--> statement-breakpoint
ALTER TABLE `users` ADD `totp_last_step` integer;--> statement-breakpoint
ALTER TABLE `users` ADD `recovery_code` text;--> statement-breakpoint
ALTER TABLE `users` ADD `recovery_code_hash` text;