CREATE TABLE "relay_project_homes" (
	"placeKey" text PRIMARY KEY NOT NULL,
	"projectKey" text
);
--> statement-breakpoint
CREATE TABLE "relay_project_moves" (
	"operationId" text PRIMARY KEY NOT NULL,
	"completedAt" timestamp with time zone DEFAULT now() NOT NULL
);
