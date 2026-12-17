CREATE TABLE `cli_clients` (
	`id` text PRIMARY KEY,
	`userId` text,
	`name` text NOT NULL,
	`permission` text,
	`tokenHash` text UNIQUE,
	`deviceCodeHash` text UNIQUE,
	`userCode` text,
	`userCodeHash` text UNIQUE,
	`requestedAt` text NOT NULL,
	`expiresAt` text NOT NULL,
	`approvedAt` text,
	`deniedAt` text,
	`lastUsedAt` text,
	CONSTRAINT `fk_cli_clients_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
