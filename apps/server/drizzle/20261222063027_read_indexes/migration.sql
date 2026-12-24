CREATE INDEX `session_items_kind` ON `session_items` (`sessionId`,`kind`,`id`);--> statement-breakpoint
CREATE INDEX `crd_batches_state` ON `crd_batches` (`coordinator_id`,`state`,`n`);--> statement-breakpoint
CREATE INDEX `crd_entries_held` ON `crd_entries` (`coordinator_id`,`seq`) WHERE ("crd_entries"."held" is not null);--> statement-breakpoint
CREATE INDEX `crd_entries_unsent` ON `crd_entries` (`coordinator_id`,`in_batch`,`seq`) WHERE ((("crd_entries"."in_batch" is null)) and (("crd_entries"."expects" is not null)));--> statement-breakpoint
CREATE INDEX `crd_entries_files` ON `crd_entries` (`coordinator_id`,`kind`,`files_checked_at`,`seq`);--> statement-breakpoint
CREATE INDEX `crd_entries_kind` ON `crd_entries` (`coordinator_id`,`kind`,`seq`);--> statement-breakpoint
CREATE INDEX `crd_entries_at` ON `crd_entries` (`coordinator_id`,`at`,`seq`);