ALTER TABLE `attachment_uploads` ADD `ownerId` text;--> statement-breakpoint
CREATE INDEX `attachment_uploads_owner_size` ON `attachment_uploads` (`ownerId`,`size`);