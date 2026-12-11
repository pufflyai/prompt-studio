CREATE TABLE "publisher_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"namespace" text NOT NULL,
	"digest" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "publisher_credentials_digest_unique" UNIQUE("digest")
);
--> statement-breakpoint
CREATE TABLE "publishers" (
	"namespace" text PRIMARY KEY NOT NULL,
	"owner_issuer" text NOT NULL,
	"owner_subject" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "extension_releases" ADD COLUMN "display_name" text;--> statement-breakpoint
ALTER TABLE "extension_releases" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "extension_releases" ADD COLUMN "icon" text;--> statement-breakpoint
ALTER TABLE "extension_releases" ADD COLUMN "extension_pack" jsonb;--> statement-breakpoint
ALTER TABLE "publisher_credentials" ADD CONSTRAINT "publisher_credentials_namespace_publishers_namespace_fk" FOREIGN KEY ("namespace") REFERENCES "public"."publishers"("namespace") ON DELETE no action ON UPDATE no action;