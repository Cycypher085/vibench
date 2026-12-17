CREATE TABLE `agent_quota` (
	`deviceId` text NOT NULL,
	`agent` text NOT NULL,
	`account` text DEFAULT '' NOT NULL,
	`window` text NOT NULL,
	`status` text,
	`usedPercent` real,
	`resetsAt` text,
	`observedAt` text NOT NULL,
	`sessionId` text NOT NULL,
	`seq` integer NOT NULL,
	CONSTRAINT `agent_quota_pk` PRIMARY KEY(`deviceId`, `agent`, `account`, `window`),
	CONSTRAINT `fk_agent_quota_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`),
	CONSTRAINT `fk_agent_quota_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`)
);
--> statement-breakpoint
CREATE TABLE `device_access` (
	`subDeviceId` text NOT NULL,
	`masterDeviceId` text NOT NULL,
	`state` text NOT NULL,
	`hostKeys` text NOT NULL,
	`authorizedAt` text NOT NULL,
	CONSTRAINT `device_access_pk` PRIMARY KEY(`subDeviceId`, `masterDeviceId`),
	CONSTRAINT `fk_device_access_subDeviceId_devices_id_fk` FOREIGN KEY (`subDeviceId`) REFERENCES `devices`(`id`),
	CONSTRAINT `fk_device_access_masterDeviceId_devices_id_fk` FOREIGN KEY (`masterDeviceId`) REFERENCES `devices`(`id`)
);
--> statement-breakpoint
CREATE TABLE `device_agents` (
	`deviceId` text NOT NULL,
	`agent` text NOT NULL,
	`installed` integer NOT NULL,
	`version` text,
	`authenticated` integer NOT NULL,
	`account` text,
	`checkedAt` text NOT NULL,
	CONSTRAINT `device_agents_pk` PRIMARY KEY(`deviceId`, `agent`),
	CONSTRAINT `fk_device_agents_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`)
);
--> statement-breakpoint
CREATE TABLE `pairing_codes` (
	`id` text PRIMARY KEY,
	`codeHash` text NOT NULL UNIQUE,
	`name` text,
	`createdAt` text NOT NULL,
	`expiresAt` text NOT NULL,
	`usedAt` text,
	`deviceId` text,
	CONSTRAINT `fk_pairing_codes_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`)
);
--> statement-breakpoint
CREATE TABLE `project_workspaces` (
	`projectId` text NOT NULL,
	`deviceId` text NOT NULL,
	`path` text NOT NULL,
	`preparedAt` text NOT NULL,
	CONSTRAINT `project_workspaces_pk` PRIMARY KEY(`projectId`, `deviceId`),
	CONSTRAINT `fk_project_workspaces_projectId_projects_id_fk` FOREIGN KEY (`projectId`) REFERENCES `projects`(`id`),
	CONSTRAINT `fk_project_workspaces_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`)
);
--> statement-breakpoint
ALTER TABLE `devices` ADD `tokenHash` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `removedAt` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `home` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `sshPublicKey` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `sshTarget` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `claudeProxy` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `autoUpdate` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `devices` ADD `upgradeFrom` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `upgradeSince` text;--> statement-breakpoint
ALTER TABLE `devices` ADD `checkReport` text;--> statement-breakpoint
ALTER TABLE `issues` ADD `deviceId` text REFERENCES devices(id);--> statement-breakpoint
ALTER TABLE `sessions` ADD `systemAppend` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `deliveryBranch` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `deliveryCommit` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `deliveryCommittedAt` text;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_devices` (
	`tokenHash` text UNIQUE,
	`removedAt` text,
	`home` text,
	`sshPublicKey` text,
	`sshTarget` text,
	`claudeProxy` text,
	`autoUpdate` integer DEFAULT false NOT NULL,
	`upgradeFrom` text,
	`upgradeSince` text,
	`checkReport` text,
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`version` text NOT NULL,
	`os` text NOT NULL,
	`arch` text NOT NULL,
	`claudePath` text,
	`claudeVersion` text,
	`claudeGuard` text,
	`createdAt` text NOT NULL,
	`lastConnectedAt` text,
	`lastDisconnectedAt` text
);
--> statement-breakpoint
INSERT INTO `__new_devices`(`id`, `name`, `version`, `os`, `arch`, `claudePath`, `claudeVersion`, `claudeGuard`, `createdAt`, `lastConnectedAt`, `lastDisconnectedAt`) SELECT `id`, `name`, `version`, `os`, `arch`, `claudePath`, `claudeVersion`, `claudeGuard`, `createdAt`, `lastConnectedAt`, `lastDisconnectedAt` FROM `devices`;--> statement-breakpoint
DROP TABLE `devices`;--> statement-breakpoint
ALTER TABLE `__new_devices` RENAME TO `devices`;--> statement-breakpoint
PRAGMA foreign_keys=ON;