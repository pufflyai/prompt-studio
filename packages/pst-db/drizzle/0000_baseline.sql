CREATE TABLE `automation_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_by` text NOT NULL,
	`token_prefix` text NOT NULL,
	`token_digest` text NOT NULL,
	`project_id` text NOT NULL,
	`command_scopes_json` text NOT NULL,
	`expires_at` text NOT NULL,
	`last_used_at` text,
	`revoked_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `automation_tokens_prefix_idx` ON `automation_tokens` (`token_prefix`);--> statement-breakpoint
CREATE INDEX `automation_tokens_project_idx` ON `automation_tokens` (`project_id`);--> statement-breakpoint
CREATE TABLE `credentials` (
	`id` text PRIMARY KEY NOT NULL,
	`extension_id` text NOT NULL,
	`contribution_id` text NOT NULL,
	`project_id` text,
	`provider` text NOT NULL,
	`account_label` text,
	`auth_type` text NOT NULL,
	`auth_header_name` text,
	`scopes` text DEFAULT '[]' NOT NULL,
	`secret_ref` text NOT NULL,
	`expires_at` text,
	`last_check` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "credentials_auth_type_check" CHECK("credentials"."auth_type" IN ('bearer', 'header', 'oauth'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `credentials_owner_uq` ON `credentials` (`extension_id`,`contribution_id`,CASE WHEN "project_id" IS NULL THEN '' ELSE "project_id" END);--> statement-breakpoint
CREATE INDEX `credentials_project_idx` ON `credentials` (`project_id`);--> statement-breakpoint
CREATE TABLE `extensions` (
	`id` text PRIMARY KEY NOT NULL,
	`install_name` text NOT NULL,
	`extension_id` text NOT NULL,
	`display_name` text NOT NULL,
	`version` text,
	`source_kind` text NOT NULL,
	`source_path` text NOT NULL,
	`source_ref` text,
	`manifest_json` text DEFAULT '{}' NOT NULL,
	`source_hash` text,
	`loaded_revision` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`last_loaded_at` text,
	`last_error_json` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "extensions_source_kind_check" CHECK("extensions"."source_kind" IN ('local_path', 'git', 'registry')),
	CONSTRAINT "extensions_status_check" CHECK("extensions"."status" IN ('pending', 'loaded', 'error', 'missing', 'disabled'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `installed_ext_source_path_uq` ON `extensions` (`source_path`);--> statement-breakpoint
CREATE TABLE `project_extensions` (
	`project_id` text NOT NULL,
	`extension_ref` text NOT NULL,
	`display_name` text,
	`enabled` integer DEFAULT true NOT NULL,
	`config_json` text DEFAULT '{}' NOT NULL,
	`diagnostics_json` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`project_id`, `extension_ref`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`extension_ref`) REFERENCES `extensions`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `project_extensions_ref_idx` ON `project_extensions` (`extension_ref`);--> statement-breakpoint
CREATE TABLE `files` (
	`owner` text,
	`scope` text,
	`path` text,
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`file_name` text NOT NULL,
	`file_kind` text NOT NULL,
	`storage_path` text NOT NULL,
	`mime_type` text,
	`size_bytes` integer NOT NULL,
	`hash` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `files_owner_scope_idx` ON `files` (`project_id`,`owner`,`scope`);--> statement-breakpoint
CREATE UNIQUE INDEX `files_owner_path_idx` ON `files` (`owner`,`path`) WHERE "files"."path" is not null;--> statement-breakpoint
CREATE TABLE `device_preferences` (
	`scope` text NOT NULL,
	`scope_id` text NOT NULL,
	`extension_id` text DEFAULT '' NOT NULL,
	`key` text NOT NULL,
	`value` text,
	`project_id` text,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`scope`, `scope_id`, `extension_id`, `key`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `device_preferences_project_idx` ON `device_preferences` (`project_id`);--> statement-breakpoint
CREATE INDEX `device_preferences_extension_idx` ON `device_preferences` (`extension_id`);--> statement-breakpoint
CREATE TABLE `meta` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `projections` (
	`project_id` text NOT NULL,
	`item_id` text NOT NULL,
	`path` text NOT NULL,
	`root` text NOT NULL,
	`baseline_sha256` text,
	`pending_sha256` text,
	PRIMARY KEY(`project_id`, `item_id`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `schedule_cursors` (
	`project_id` text NOT NULL,
	`schedule_id` text NOT NULL,
	`occurrence` text NOT NULL,
	`status` text NOT NULL,
	`at` text NOT NULL,
	PRIMARY KEY(`project_id`, `schedule_id`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "schedule_cursors_status_check" CHECK("schedule_cursors"."status" IN ('started', 'completed', 'failed', 'skipped'))
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`source` text NOT NULL,
	`origin` text NOT NULL,
	`source_extension_id` text,
	`actor_type` text,
	`actor_id` text,
	`title` text NOT NULL,
	`body` text,
	`kind` text NOT NULL,
	`priority` text DEFAULT 'normal' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`target_json` text,
	`related_json` text DEFAULT '[]' NOT NULL,
	`actions_json` text DEFAULT '[]' NOT NULL,
	`metadata_json` text,
	`dedupe_key` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`read_at` text,
	`resolved_at` text,
	`snoozed_until` text,
	`expires_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notifications_project_status_updated_idx` ON `notifications` (`project_id`,`status`,`updated_at`,`id`);--> statement-breakpoint
CREATE INDEX `notifications_project_priority_status_idx` ON `notifications` (`project_id`,`priority`,`status`,`updated_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_project_live_dedupe_unique` ON `notifications` (`project_id`,`dedupe_key`) WHERE "notifications"."dedupe_key" IS NOT NULL AND "notifications"."status" IN ('open', 'read', 'snoozed');--> statement-breakpoint
CREATE INDEX `notifications_project_source_status_idx` ON `notifications` (`project_id`,`source_extension_id`,`status`);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`shorthand` text NOT NULL,
	`default_agent_id` text,
	`default_agent_model` text,
	`startup_script` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text
);
--> statement-breakpoint
CREATE TABLE `session_queue_entries` (
	`queue_position` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`session_id` text NOT NULL,
	`model` text,
	`steering_delivery_json` text,
	`revision` text NOT NULL,
	`prompt` text NOT NULL,
	`sender_json` text,
	`request_kind` text DEFAULT 'start' NOT NULL,
	`question_response_json` text,
	`attachments_json` text,
	`params_json` text,
	`dispatch_started_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `session_queue_entries_session_id_idx` ON `session_queue_entries` (`session_id`);--> statement-breakpoint
CREATE TABLE `session_submissions` (
	`project_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`extension_id` text NOT NULL,
	`key` text NOT NULL,
	`fingerprint` text NOT NULL,
	`device_id` text NOT NULL,
	`session_id` text NOT NULL,
	`queue_position` integer NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`assistant_message_ids` text DEFAULT '[]' NOT NULL,
	`exit_cause` text,
	`created_at` text NOT NULL,
	`deleted_at` text,
	PRIMARY KEY(`project_id`, `owner_id`, `extension_id`, `key`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `session_submissions_session_idx` ON `session_submissions` (`session_id`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`change_positions` text,
	`usage_json` text,
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text,
	`title` text NOT NULL,
	`status` text DEFAULT 'in_progress' NOT NULL,
	`project_id` text,
	`archived` integer DEFAULT false NOT NULL,
	`last_request_started` text,
	`last_request_ended` text,
	`agent` text,
	`last_selected_model` text,
	`agent_session_id` text,
	`session_file_id` text,
	`original_session_id` text,
	`cwd` text,
	`params_json` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sessions_status_check" CHECK("sessions"."status" IN ('in_progress', 'awaiting_input', 'queued', 'completed', 'failed', 'cancelled', 'disconnected'))
);
--> statement-breakpoint
CREATE INDEX `sessions_project_created_id_idx` ON `sessions` (`project_id`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `sessions_workspace_idx` ON `sessions` (`workspace_id`);--> statement-breakpoint
CREATE INDEX `sessions_file_idx` ON `sessions` (`session_file_id`);--> statement-breakpoint
CREATE TABLE `workspaces` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`branch` text,
	`root_path` text,
	`provider_id` text DEFAULT 'pstdio.root' NOT NULL,
	`provider_params_json` text DEFAULT '{}' NOT NULL,
	`provider_ref_json` text,
	`provider_state` text DEFAULT 'ready' NOT NULL,
	`execution_kind` text DEFAULT 'local' NOT NULL,
	`provider_operation_id` text,
	`provider_operation_kind` text,
	`provider_error_json` text,
	`provider_capabilities_json` text DEFAULT '{"files":"write","diff":true,"merge":true,"rebase":true,"delete":true}' NOT NULL,
	`display_path` text,
	`is_default` integer DEFAULT false NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`workspace_shorthand` text NOT NULL,
	`initializing` integer DEFAULT false NOT NULL,
	`setup_error` text,
	`startup_log_file_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`startup_log_file_id`) REFERENCES `files`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "workspaces_execution_kind_check" CHECK("workspaces"."execution_kind" IN ('local', 'remote'))
);
--> statement-breakpoint
CREATE INDEX `workspaces_project_idx` ON `workspaces` (`project_id`);--> statement-breakpoint
CREATE INDEX `workspaces_startup_log_file_idx` ON `workspaces` (`startup_log_file_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `workspaces_project_workspace_shorthand_idx` ON `workspaces` (`project_id`,`workspace_shorthand`);--> statement-breakpoint
CREATE UNIQUE INDEX `workspaces_project_default_idx` ON `workspaces` (`project_id`) WHERE "workspaces"."is_default" = true;--> statement-breakpoint
CREATE UNIQUE INDEX `workspaces_project_active_name_idx` ON `workspaces` (`project_id`,`name`) WHERE "workspaces"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `workspaces_active_root_path_idx` ON `workspaces` (`root_path`) WHERE "workspaces"."deleted_at" is null;