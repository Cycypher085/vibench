CREATE TABLE `setup_guide` (
	`userId` text PRIMARY KEY,
	`skipped` text NOT NULL,
	`defaultsConfirmedAt` text,
	`firstCoordinatorId` text,
	`closedAt` text,
	`cardDismissedAt` text,
	`completedAt` text,
	`acknowledgedRevision` integer NOT NULL,
	CONSTRAINT `fk_setup_guide_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
-- An installation already in use does not get the guide.
INSERT INTO `setup_guide` (`userId`, `skipped`, `completedAt`, `acknowledgedRevision`) SELECT `id`, '[]', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 1 FROM `users` WHERE EXISTS (SELECT 1 FROM `projects`);
