CREATE TABLE `issue_choices` (
	`userId` text PRIMARY KEY,
	`choices` text NOT NULL,
	`updatedAt` text NOT NULL,
	CONSTRAINT `fk_issue_choices_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
