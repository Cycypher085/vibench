CREATE TABLE `push_subscriptions` (
	`id` text PRIMARY KEY,
	`userId` text NOT NULL,
	`endpoint` text NOT NULL UNIQUE,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`name` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`lastSuccessAt` text,
	`lastFailureAt` text,
	`lastFailure` text,
	CONSTRAINT `fk_push_subscriptions_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `push_vapid_keys` (
	`id` text PRIMARY KEY,
	`publicKey` text NOT NULL,
	`privateKey` text NOT NULL,
	`createdAt` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `issues` ADD `attentionPushedSince` text;
--> statement-breakpoint
UPDATE issues SET attentionPushedSince = attentionSince WHERE attentionSince IS NOT NULL;
