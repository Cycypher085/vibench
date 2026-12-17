PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_agent_quota` (
	`deviceId` text NOT NULL,
	`agent` text NOT NULL,
	`account` text DEFAULT '' NOT NULL,
	`window` text NOT NULL,
	`status` text,
	`usedPercent` real,
	`resetsAt` text,
	`observedAt` text NOT NULL,
	`sessionId` text,
	`seq` integer NOT NULL,
	CONSTRAINT `agent_quota_pk` PRIMARY KEY(`deviceId`, `agent`, `account`, `window`),
	CONSTRAINT `fk_agent_quota_deviceId_devices_id_fk` FOREIGN KEY (`deviceId`) REFERENCES `devices`(`id`),
	CONSTRAINT `fk_agent_quota_sessionId_sessions_id_fk` FOREIGN KEY (`sessionId`) REFERENCES `sessions`(`id`)
);
--> statement-breakpoint
INSERT INTO `__new_agent_quota`(`deviceId`, `agent`, `account`, `window`, `status`, `usedPercent`, `resetsAt`, `observedAt`, `sessionId`, `seq`) SELECT `deviceId`, `agent`, `account`, `window`, `status`, `usedPercent`, `resetsAt`, `observedAt`, `sessionId`, `seq` FROM `agent_quota`;--> statement-breakpoint
DROP TABLE `agent_quota`;--> statement-breakpoint
ALTER TABLE `__new_agent_quota` RENAME TO `agent_quota`;--> statement-breakpoint
PRAGMA foreign_keys=ON;