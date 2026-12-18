CREATE TABLE `coordinator_report_labels` (
	`coordinator_id` text NOT NULL,
	`subject` text NOT NULL,
	`source` text NOT NULL,
	`text` text,
	`hidden` integer NOT NULL,
	`check` integer NOT NULL,
	`allowed` integer NOT NULL,
	`by` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `coordinator_report_labels_pk` PRIMARY KEY(`coordinator_id`, `subject`),
	CONSTRAINT `fk_coordinator_report_labels_coordinator_id_crd_coordinators_id_fk` FOREIGN KEY (`coordinator_id`) REFERENCES `crd_coordinators`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `coordinator_report_rewrites` (
	`coordinator_id` text PRIMARY KEY,
	`session_id` text NOT NULL UNIQUE,
	`state` text NOT NULL,
	`asked` integer NOT NULL,
	`error` text,
	`started_at` text NOT NULL,
	CONSTRAINT `fk_coordinator_report_rewrites_coordinator_id_crd_coordinators_id_fk` FOREIGN KEY (`coordinator_id`) REFERENCES `crd_coordinators`(`id`) ON DELETE CASCADE
);
