CREATE TABLE `passkey_links` (
	`id` text PRIMARY KEY,
	`tokenHash` text NOT NULL UNIQUE,
	`createdAt` text NOT NULL,
	`expiresAt` text NOT NULL,
	`usedAt` text,
	`revokedAt` text,
	`passkeyId` text
);
--> statement-breakpoint
CREATE TABLE `passkeys` (
	`id` text PRIMARY KEY,
	`userId` text NOT NULL,
	`credentialId` text NOT NULL UNIQUE,
	`publicKey` blob NOT NULL,
	`counter` integer NOT NULL,
	`transports` text NOT NULL,
	`deviceType` text NOT NULL,
	`backedUp` integer NOT NULL,
	`rpId` text NOT NULL,
	`name` text NOT NULL,
	`createdAt` text NOT NULL,
	`lastUsedAt` text,
	CONSTRAINT `fk_passkeys_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `logins` ADD `passkeyId` text REFERENCES passkeys(id) ON DELETE CASCADE;