PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_coHostSession` (
	`id` text PRIMARY KEY NOT NULL,
	`venueId` text NOT NULL,
	`tokenHash` text NOT NULL,
	`accessVersion` integer NOT NULL,
	`createdAt` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`expiresAt` integer,
	FOREIGN KEY (`venueId`) REFERENCES `venue`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_coHostSession`("id", "venueId", "tokenHash", "accessVersion", "createdAt", "expiresAt") SELECT "id", "venueId", "tokenHash", "accessVersion", "createdAt", "expiresAt" FROM `coHostSession`;--> statement-breakpoint
DROP TABLE `coHostSession`;--> statement-breakpoint
ALTER TABLE `__new_coHostSession` RENAME TO `coHostSession`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `coHostSession_tokenHash_unique` ON `coHostSession` (`tokenHash`);--> statement-breakpoint
CREATE INDEX `co_host_expiry` ON `coHostSession` (`expiresAt`);