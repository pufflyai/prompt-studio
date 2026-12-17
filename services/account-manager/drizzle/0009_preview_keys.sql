CREATE TABLE "manager_preview_keys" (
	"keyId" uuid PRIMARY KEY NOT NULL,
	"accountId" text NOT NULL,
	"deviceId" text NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"revokeRequestedAt" timestamp with time zone,
	"retryAt" timestamp with time zone,
	"principalId" uuid NOT NULL
);
--> statement-breakpoint
CREATE INDEX "manager_preview_keys_by_device" ON "manager_preview_keys" USING btree ("accountId","deviceId");--> statement-breakpoint
CREATE INDEX "manager_preview_keys_expiry" ON "manager_preview_keys" USING btree ("expiresAt");--> statement-breakpoint
CREATE INDEX "manager_preview_keys_pending" ON "manager_preview_keys" USING btree ("retryAt","revokeRequestedAt") WHERE "manager_preview_keys"."revokeRequestedAt" IS NOT NULL;