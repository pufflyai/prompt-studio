CREATE TABLE "manager_subscriptions" (
	"accountId" text PRIMARY KEY NOT NULL,
	"customerId" text NOT NULL,
	"subscriptionId" text,
	"state" text DEFAULT 'none' NOT NULL,
	"seats" integer DEFAULT 0 NOT NULL,
	"pageEndsAt" timestamp with time zone,
	"changingUntil" timestamp with time zone,
	"pausesOn" timestamp with time zone,
	"readAt" timestamp with time zone,
	CONSTRAINT "manager_subscriptions_customerId_unique" UNIQUE("customerId")
);
--> statement-breakpoint
ALTER TABLE "manager_subscriptions" ADD CONSTRAINT "manager_subscriptions_accountId_manager_accounts_id_fk" FOREIGN KEY ("accountId") REFERENCES "public"."manager_accounts"("id") ON DELETE no action ON UPDATE no action;