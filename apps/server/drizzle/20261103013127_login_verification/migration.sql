ALTER TABLE `logins` ADD `verifiedAt` text;--> statement-breakpoint
-- Security review B-O1: a passkey login now lasts 30 days from its last use instead of 180. The ones
-- signed for 180 days end where the new rule would have ended them; none is given more time. Their
-- verifiedAt stays null, so a sensitive operation asks for a fresh user verification first.
UPDATE `logins` SET `expiresAt` = min(`expiresAt`, strftime('%Y-%m-%dT%H:%M:%fZ', `lastSeenAt`, '+30 days')) WHERE `passkeyId` IS NOT NULL;
