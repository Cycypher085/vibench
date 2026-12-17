CREATE TABLE `agent_presets` (
	`userId` text PRIMARY KEY,
	`presets` text NOT NULL,
	`lastUsedId` text,
	CONSTRAINT `fk_agent_presets_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
