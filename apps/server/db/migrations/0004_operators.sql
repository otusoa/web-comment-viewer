ALTER TABLE `venueSession` RENAME COLUMN "entryMethod" TO "method";--> statement-breakpoint
ALTER TABLE `venueSession` RENAME COLUMN "authSessionId" TO "sourceId";--> statement-breakpoint
ALTER TABLE `venueSession` RENAME COLUMN "authSourceId" TO "sourceUser";--> statement-breakpoint
DROP INDEX `venue_session_auth`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_operatorInvitation` (
	`id` text PRIMARY KEY NOT NULL,
	`tokenHash` text NOT NULL,
	`createdAt` integer NOT NULL,
	`expiresAt` integer NOT NULL,
	`usedAt` integer,
	`revokedAt` integer
);
--> statement-breakpoint
INSERT INTO `__new_operatorInvitation`("id", "tokenHash", "createdAt", "expiresAt", "usedAt", "revokedAt") SELECT "id", "tokenHash", "createdAt", "expiresAt", "usedAt", "revokedAt" FROM `operatorInvitation`;--> statement-breakpoint
DROP TABLE `operatorInvitation`;--> statement-breakpoint
ALTER TABLE `__new_operatorInvitation` RENAME TO `operatorInvitation`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `operatorInvitation_tokenHash_unique` ON `operatorInvitation` (`tokenHash`);--> statement-breakpoint
CREATE TABLE `__new_passwordResetToken` (
	`id` text PRIMARY KEY NOT NULL,
	`tokenHash` text NOT NULL,
	`createdAt` integer NOT NULL,
	`expiresAt` integer NOT NULL,
	`usedAt` integer,
	`revokedAt` integer,
	`userId` text NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_passwordResetToken`("id", "tokenHash", "createdAt", "expiresAt", "usedAt", "revokedAt", "userId") SELECT "id", "tokenHash", "createdAt", "expiresAt", "usedAt", "revokedAt", "userId" FROM `passwordResetToken`;--> statement-breakpoint
DROP TABLE `passwordResetToken`;--> statement-breakpoint
ALTER TABLE `__new_passwordResetToken` RENAME TO `passwordResetToken`;--> statement-breakpoint
CREATE UNIQUE INDEX `passwordResetToken_tokenHash_unique` ON `passwordResetToken` (`tokenHash`);--> statement-breakpoint
CREATE TABLE `__new_user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`username` text,
	`display_username` text,
	`role` text DEFAULT 'operator' NOT NULL,
	`banned` integer DEFAULT false NOT NULL,
	`ban_reason` text,
	`ban_expires` integer,
	CONSTRAINT "management_role" CHECK("__new_user"."role" in ('admin','operator'))
);
--> statement-breakpoint
INSERT INTO `__new_user`("id", "name", "email", "email_verified", "image", "created_at", "updated_at", "username", "display_username", "role", "banned", "ban_reason", "ban_expires") SELECT "id", "name", "email", "email_verified", "image", "created_at", "updated_at", "username", "display_username", "role", "banned", "ban_reason", "ban_expires" FROM `user`;--> statement-breakpoint
DROP TABLE `user`;--> statement-breakpoint
ALTER TABLE `__new_user` RENAME TO `user`;--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `user_username_unique` ON `user` (`username`);--> statement-breakpoint
CREATE UNIQUE INDEX `single_admin` ON `user` (`role`) WHERE "user"."role" = 'admin';