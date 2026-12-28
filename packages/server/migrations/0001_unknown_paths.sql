CREATE TABLE `unknown_paths` (
	`path` text NOT NULL,
	`method` text NOT NULL,
	`client_name` text NOT NULL,
	`client_version` text NOT NULL,
	`last_seen_at` integer NOT NULL,
	PRIMARY KEY(`path`, `method`, `client_name`, `client_version`)
);
