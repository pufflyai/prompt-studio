import { boolean, foreignKey, integer, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

export const publishers = pgTable("publishers", {
  namespace: text("namespace").primaryKey(),
  ownerIssuer: text("owner_issuer").notNull(),
  ownerSubject: text("owner_subject").notNull(),
});

export const publisherCredentials = pgTable("publisher_credentials", {
  id: text("id").primaryKey(),
  namespace: text("namespace")
    .notNull()
    .references(() => publishers.namespace),
  digest: text("digest").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export const extensionReleases = pgTable(
  "extension_releases",
  {
    extensionId: text("extension_id").notNull(),
    version: text("version").notNull(),
    enginesPstdio: text("engines_pstdio").notNull(),
    sha256: text("sha256").notNull(),
    previewSha256: text("preview_sha256"),
    displayName: text("display_name"),
    description: text("description"),
    icon: text("icon"),
    extensionPack: jsonb("extension_pack").$type<string[]>(),
    withdrawn: boolean("withdrawn").notNull().default(false),
    publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.extensionId, table.version] })],
);

export const extensionReleaseBundles = pgTable(
  "extension_release_bundles",
  {
    extensionId: text("extension_id").notNull(),
    version: text("version").notNull(),
    host: text("host").notNull(),
    sha256: text("sha256").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.extensionId, table.version, table.host] }),
    foreignKey({
      columns: [table.extensionId, table.version],
      foreignColumns: [extensionReleases.extensionId, extensionReleases.version],
    }).onDelete("cascade"),
  ],
);
