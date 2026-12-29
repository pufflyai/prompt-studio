CREATE TABLE "manager_project_clears" (
	"accountId" text NOT NULL,
	"workbenchId" text NOT NULL,
	"operationId" text NOT NULL,
	"dueAt" timestamp with time zone NOT NULL,
	CONSTRAINT "manager_project_clears_accountId_workbenchId_pk" PRIMARY KEY("accountId","workbenchId")
);
--> statement-breakpoint
ALTER TABLE "manager_teams" ADD COLUMN "membersOpenAllProjects" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "manager_workbenches" ADD COLUMN "movedFrom" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "manager_project_clears" ADD CONSTRAINT "manager_project_clears_accountId_manager_accounts_id_fk" FOREIGN KEY ("accountId") REFERENCES "public"."manager_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "manager_project_clears_due" ON "manager_project_clears" USING btree ("dueAt");