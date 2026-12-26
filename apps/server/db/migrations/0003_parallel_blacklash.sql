CREATE TABLE `operatorInvitation` (
	`id` text PRIMARY KEY NOT NULL,
	`tokenHash` text NOT NULL,
	`expiresAt` integer NOT NULL,
	`usedAt` integer,
	`revokedAt` integer,
	`createdAt` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `operatorInvitation_tokenHash_unique` ON `operatorInvitation` (`tokenHash`);--> statement-breakpoint
CREATE INDEX `operator_invitation_expiry` ON `operatorInvitation` (`expiresAt`);--> statement-breakpoint
CREATE TABLE `passwordResetToken` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`tokenHash` text NOT NULL,
	`expiresAt` integer NOT NULL,
	`usedAt` integer,
	`revokedAt` integer,
	`createdAt` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `passwordResetToken_tokenHash_unique` ON `passwordResetToken` (`tokenHash`);--> statement-breakpoint
CREATE INDEX `password_reset_user` ON `passwordResetToken` (`userId`);--> statement-breakpoint
CREATE INDEX `password_reset_expiry` ON `passwordResetToken` (`expiresAt`);--> statement-breakpoint
ALTER TABLE `venueSession` ADD `entryMethod` text DEFAULT 'pin' NOT NULL;--> statement-breakpoint
ALTER TABLE `venueSession` ADD `authSourceId` text;--> statement-breakpoint
ALTER TABLE `venueSession` ADD `authSessionId` text;--> statement-breakpoint
CREATE INDEX `venue_session_auth` ON `venueSession` (`authSourceId`,`authSessionId`);--> statement-breakpoint
ALTER TABLE `session` ADD `impersonated_by` text;--> statement-breakpoint
ALTER TABLE `user` ADD `role` text;--> statement-breakpoint
ALTER TABLE `user` ADD `banned` integer DEFAULT false;--> statement-breakpoint
ALTER TABLE `user` ADD `ban_reason` text;--> statement-breakpoint
ALTER TABLE `user` ADD `ban_expires` integer;
--> statement-breakpoint
UPDATE `user` SET `role` = 'admin', `banned` = 0 WHERE `id` = 'admin';
--> statement-breakpoint
CREATE UNIQUE INDEX `user_single_admin_idx` ON `user` (`role`) WHERE `role` = 'admin';
--> statement-breakpoint
DELETE FROM `venueSession`;
