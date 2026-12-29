ALTER TABLE `record_preferences` ADD `archived_at` integer;--> statement-breakpoint
ALTER TABLE `records` ADD `deleted_at` integer;--> statement-breakpoint
CREATE INDEX `records_deleted_at` ON `records` (`deleted_at`) WHERE "records"."deleted_at" is not null;