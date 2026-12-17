CREATE TABLE `device_samples` (
	`deviceId` text NOT NULL,
	`at` text NOT NULL,
	`working` integer NOT NULL,
	`idle` integer NOT NULL,
	`unattributed` integer NOT NULL,
	`agentRssBytes` integer NOT NULL,
	`load1` real NOT NULL,
	`cpuCount` integer NOT NULL,
	`memUsedBytes` integer,
	`memTotalBytes` integer NOT NULL,
	CONSTRAINT `device_samples_pk` PRIMARY KEY(`deviceId`, `at`),
	CONSTRAINT `fk_device_samples_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`) ON DELETE CASCADE
);
