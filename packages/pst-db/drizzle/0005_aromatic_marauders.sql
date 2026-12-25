ALTER TABLE "automation_tokens" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notifications" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "automation_runs" DROP CONSTRAINT "automation_runs_token_id_automation_tokens_id_fk";
--> statement-breakpoint
DROP TABLE "automation_tokens" CASCADE;--> statement-breakpoint
DROP TABLE "notifications" CASCADE;--> statement-breakpoint
ALTER TABLE "automation_runs" DROP COLUMN "token_id";