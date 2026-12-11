CREATE TABLE "session_instruction_files" (
	"session_id" text PRIMARY KEY NOT NULL,
	"extension_id" text NOT NULL,
	"asset" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "session_instruction_files" ADD CONSTRAINT "session_instruction_files_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;