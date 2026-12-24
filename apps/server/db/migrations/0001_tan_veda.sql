CREATE TABLE `coHostSession` (
	`id` text PRIMARY KEY NOT NULL,
	`venueId` text NOT NULL,
	`tokenHash` text NOT NULL,
	`accessVersion` integer NOT NULL,
	`createdAt` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`expiresAt` integer NOT NULL,
	FOREIGN KEY (`venueId`) REFERENCES `venue`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `coHostSession_tokenHash_unique` ON `coHostSession` (`tokenHash`);--> statement-breakpoint
CREATE INDEX `co_host_expiry` ON `coHostSession` (`expiresAt`);--> statement-breakpoint
ALTER TABLE `pinAttempt` ADD `purpose` text DEFAULT 'entry' NOT NULL;--> statement-breakpoint
ALTER TABLE `venue` ADD `encryptedCoHostPin` text;--> statement-breakpoint
ALTER TABLE `venue` ADD `coHostPinExpiresAt` integer;--> statement-breakpoint
ALTER TABLE `venue` ADD `coHostAccessVersion` integer DEFAULT 0 NOT NULL;