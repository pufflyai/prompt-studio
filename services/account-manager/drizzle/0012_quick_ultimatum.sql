ALTER TABLE "manager_preview_keys" ADD COLUMN "previewPath" text;--> statement-breakpoint
ALTER TABLE "manager_preview_keys" ADD COLUMN "previewReference" text;--> statement-breakpoint
ALTER TABLE "manager_preview_keys" ADD COLUMN "registeredAt" timestamp with time zone DEFAULT now() NOT NULL;