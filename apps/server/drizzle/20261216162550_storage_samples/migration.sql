CREATE TABLE `storage_latest` (
	`deviceId` text PRIMARY KEY,
	`reading` text NOT NULL,
	CONSTRAINT `fk_storage_latest_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `storage_samples` (
	`deviceId` text NOT NULL,
	`date` text NOT NULL,
	`at` text NOT NULL,
	`categories` text,
	CONSTRAINT `storage_samples_pk` PRIMARY KEY(`deviceId`, `date`),
	CONSTRAINT `fk_storage_samples_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`) ON DELETE CASCADE
);
