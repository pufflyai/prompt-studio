CREATE TABLE "relay_retired_heads" (
	"projectKey" text NOT NULL,
	"documentId" text NOT NULL,
	"spaceOwner" text,
	"lastSequence" bigint NOT NULL,
	CONSTRAINT "relay_retired_heads_projectKey_documentId_pk" PRIMARY KEY("projectKey","documentId")
);
--> statement-breakpoint
ALTER TABLE "relay_retired_heads" ADD CONSTRAINT "relay_retired_heads_projectKey_relay_sync_projects_projectKey_fk" FOREIGN KEY ("projectKey") REFERENCES "public"."relay_sync_projects"("projectKey") ON DELETE cascade ON UPDATE no action;