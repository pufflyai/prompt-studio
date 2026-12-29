CREATE TABLE "relay_project_clears" (
	"operationId" text PRIMARY KEY NOT NULL,
	"projectKey" text NOT NULL,
	"completedAt" timestamp with time zone DEFAULT now() NOT NULL
);
