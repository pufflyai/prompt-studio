CREATE TABLE "manager_project_moves" (
	"fromAccountId" text NOT NULL,
	"workbenchId" text NOT NULL,
	"toAccountId" text NOT NULL,
	"operationId" text NOT NULL,
	"requestedBy" text NOT NULL,
	"state" text NOT NULL,
	"requestedAt" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "manager_project_moves_fromAccountId_workbenchId_pk" PRIMARY KEY("fromAccountId","workbenchId"),
	CONSTRAINT "manager_project_moves_operationId_unique" UNIQUE("operationId")
);
--> statement-breakpoint
ALTER TABLE "manager_teams" ADD COLUMN "membersOpenAllProjects" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "manager_project_moves" ADD CONSTRAINT "manager_project_moves_fromAccountId_manager_accounts_id_fk" FOREIGN KEY ("fromAccountId") REFERENCES "public"."manager_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manager_project_moves" ADD CONSTRAINT "manager_project_moves_toAccountId_manager_accounts_id_fk" FOREIGN KEY ("toAccountId") REFERENCES "public"."manager_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "manager_project_moves_destination" ON "manager_project_moves" USING btree ("toAccountId","workbenchId");