-- vibench:removes-rows logins, passkeys
-- Decision 16 of the hosted PWA plan: passkeys from before pairing were never released and are not
-- migrated. They and the logins made with them go; password logins stay.
DELETE FROM `logins` WHERE `passkeyId` IS NOT NULL;--> statement-breakpoint
DELETE FROM `passkeys`;--> statement-breakpoint
UPDATE `passkey_links` SET `revokedAt` = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE `usedAt` IS NULL AND `revokedAt` IS NULL;--> statement-breakpoint
ALTER TABLE `passkey_links` ADD `hostId` text;--> statement-breakpoint
ALTER TABLE `passkey_links` ADD `hostPublicKey` text;--> statement-breakpoint
ALTER TABLE `passkeys` ADD `userHandle` text NOT NULL;--> statement-breakpoint
ALTER TABLE `passkeys` ADD `hostId` text NOT NULL;
