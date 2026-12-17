-- vibench:removes-rows push_subscriptions
-- Decision 16 of the hosted PWA plan: subscriptions from before hosted push were never released, and
-- nothing tells whether one was made locally or remotely, or with which passkey. They go; a device
-- turns notifications on again. The VAPID keys stay. The table is rebuilt empty for its constraints.
DELETE FROM `push_subscriptions`;--> statement-breakpoint
CREATE TABLE `__new_push_subscriptions` (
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
	`deliveryScope` text NOT NULL,
	`hostId` text,
	`passkeyId` text,
	`authorizationRevision` integer NOT NULL,
	CONSTRAINT `fk_push_subscriptions_userId_users_id_fk` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_push_subscriptions_passkeyId_passkeys_id_fk` FOREIGN KEY (`passkeyId`) REFERENCES `passkeys`(`id`) ON DELETE CASCADE,
	CONSTRAINT "push_subscriptions_scope" CHECK(("deliveryScope" = 'local' AND "hostId" IS NULL AND "passkeyId" IS NULL) OR ("deliveryScope" = 'hosted' AND "hostId" IS NOT NULL AND "passkeyId" IS NOT NULL)),
	CONSTRAINT "push_subscriptions_revision" CHECK("authorizationRevision" >= 1)
);
--> statement-breakpoint
DROP TABLE `push_subscriptions`;--> statement-breakpoint
ALTER TABLE `__new_push_subscriptions` RENAME TO `push_subscriptions`;
