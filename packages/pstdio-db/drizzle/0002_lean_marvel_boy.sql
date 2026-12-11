CREATE TABLE "session_submissions" (
	"project_id" text NOT NULL,
	"owner_id" text NOT NULL,
	"extension_id" text NOT NULL,
	"key" text NOT NULL,
	"fingerprint" text NOT NULL,
	"device_id" text NOT NULL,
	"session_id" text NOT NULL,
	"queue_position" integer NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"assistant_message_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"exit_cause" text,
	"created_at" timestamp with time zone NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "session_submissions_project_id_owner_id_extension_id_key_pk" PRIMARY KEY("project_id","owner_id","extension_id","key")
);
--> statement-breakpoint
ALTER TABLE "session_submissions" ADD CONSTRAINT "session_submissions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "session_submissions_session_idx" ON "session_submissions" USING btree ("session_id");