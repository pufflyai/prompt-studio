ALTER TABLE "relay_sync_documents" ADD COLUMN "format" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "relay_sync_projects" ADD COLUMN "format" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "relay_sync_projects" ADD COLUMN "cutoverAt" timestamp with time zone;