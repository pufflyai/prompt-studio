DROP INDEX `device_preferences_project_idx`;--> statement-breakpoint
CREATE INDEX `device_preferences_project_page_idx` ON `device_preferences` (`project_id`,`scope`,`scope_id`,`extension_id`,`key`);