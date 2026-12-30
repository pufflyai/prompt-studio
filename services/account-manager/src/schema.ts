import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { Json } from "pst-sync-contracts";

export const accounts = pgTable("manager_accounts", {
  id: text().primaryKey(),
  ownerIssuer: text(),
  ownerSubject: text(),
  state: text({ enum: ["active", "disabled"] }).notNull(),
});
// Kept apart from the cached Better Auth user profile. Only verified Google sign-in updates this row.
export const googleIdentityClaims = pgTable("manager_google_identity_claims", {
  subject: text().primaryKey(),
  issuedAt: integer().notNull(),
  verifiedEmail: text(),
});
export const microsoftIdentityClaims = pgTable(
  "manager_microsoft_identity_claims",
  {
    issuer: text().notNull(),
    subject: text().notNull(),
    tenantId: text().notNull(),
    objectId: text().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.issuer, table.subject] }),
    index("manager_microsoft_identity_by_directory_object").on(table.tenantId, table.objectId),
  ],
);
export const teams = pgTable("manager_teams", {
  accountId: text()
    .primaryKey()
    .references(() => accounts.id),
  name: text().notNull(),
  // Every member can open every project. Older teams keep an access list per project.
  membersOpenAllProjects: boolean().notNull().default(false),
});
// Personal account IDs identify people. Team accounts have no Google identity of their own.
export const teamMembers = pgTable(
  "manager_team_members",
  {
    accountId: text()
      .notNull()
      .references(() => teams.accountId),
    userId: text()
      .notNull()
      .references(() => accounts.id),
    role: text({ enum: ["owner", "member"] }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.userId] }),
    uniqueIndex("manager_one_team_owner").on(table.accountId).where(sql`${table.role} = 'owner'`),
    index("manager_teams_by_user").on(table.userId, table.accountId),
  ],
);
// Prevent an older link addressed to a former email from re-admitting a removed stable user.
export const teamMemberRevocations = pgTable(
  "manager_team_member_revocations",
  {
    accountId: text()
      .notNull()
      .references(() => teams.accountId),
    userId: text()
      .notNull()
      .references(() => accounts.id),
    revokedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.accountId, table.userId] })],
);
export const teamInvitations = pgTable(
  "manager_team_invitations",
  {
    id: text().primaryKey(),
    accountId: text()
      .notNull()
      .references(() => teams.accountId),
    email: text(),
    microsoftTenantId: text(),
    microsoftObjectId: text(),
    digest: text().notNull().unique(),
    issuedAt: timestamp({ withTimezone: true }).notNull().default(sql`clock_timestamp()`),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    state: text({ enum: ["pending", "accepted", "canceled"] }).notNull(),
    acceptedBy: text().references(() => accounts.id),
    /** Places left on a link that several people can use. Null for an invitation or code for one person. */
    usesLeft: integer(),
    /** The project to open after joining. It gives no access by itself. */
    workbenchId: text(),
  },
  (table) => [
    index("manager_team_invitations_by_team").on(table.accountId, table.email),
    index("manager_team_invitations_by_microsoft_recipient").on(
      table.accountId,
      table.microsoftTenantId,
      table.microsoftObjectId,
    ),
    check(
      "manager_team_invitation_recipient",
      sql`(${table.email} is not null and ${table.microsoftTenantId} is null and ${table.microsoftObjectId} is null)
        or (${table.email} is null and ${table.microsoftTenantId} is not null and ${table.microsoftObjectId} is not null)
        or (${table.email} is null and ${table.microsoftTenantId} is null and ${table.microsoftObjectId} is null)`,
    ),
  ],
);
export const teamOwnershipOffers = pgTable("manager_team_ownership_offers", {
  accountId: text()
    .primaryKey()
    .references(() => teams.accountId),
  id: text().notNull(),
  ownerUserId: text()
    .notNull()
    .references(() => accounts.id),
  recipientUserId: text()
    .notNull()
    .references(() => accounts.id),
  state: text({ enum: ["pending", "accepted", "declined", "canceled"] }).notNull(),
});
export const accountFeatures = pgTable(
  "manager_account_features",
  {
    accountId: text()
      .notNull()
      .references(() => accounts.id),
    feature: text({ enum: ["relay"] }).notNull(),
    grantedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.accountId, table.feature] })],
);
// What the payment provider last said about the person who pays. The provider stays the source of truth.
export const subscriptions = pgTable("manager_subscriptions", {
  accountId: text()
    .primaryKey()
    .references(() => accounts.id),
  customerId: text().notNull().unique(),
  subscriptionId: text(),
  state: text({ enum: ["none", "active", "late", "ended"] })
    .notNull()
    .default("none"),
  // The seats that the payer bought, or chose on the payment page. They limit the payer's teams while the subscription
  // runs, or until that page closes.
  seats: integer().notNull().default(0),
  pageEndsAt: timestamp({ withTimezone: true }),
  // One device changes the seats at a time. If the manager stops during a change, others can start after this.
  changingUntil: timestamp({ withTimezone: true }),
  // Cloud stays on until then after a failed payment.
  pausesOn: timestamp({ withTimezone: true }),
  // When the read of the provider started. An older read never replaces a newer one.
  readAt: timestamp({ withTimezone: true }),
});
export const restoreRequests = pgTable("manager_restore_requests", {
  id: text().primaryKey(),
  fingerprint: text().notNull(),
});
export const workbenches = pgTable(
  "manager_workbenches",
  {
    accountId: text()
      .notNull()
      .references(() => accounts.id),
    id: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.accountId, table.id] })],
);
export const projectMembers = pgTable(
  "manager_project_members",
  {
    accountId: text().notNull(),
    workbenchId: text().notNull(),
    userId: text().notNull(),
    grantId: uuid().notNull().defaultRandom(),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.workbenchId, table.userId] }),
    foreignKey({
      columns: [table.accountId, table.workbenchId],
      foreignColumns: [workbenches.accountId, workbenches.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [table.accountId, table.userId],
      foreignColumns: [teamMembers.accountId, teamMembers.userId],
    }).onDelete("cascade"),
    index("manager_project_grants_by_user").on(table.accountId, table.userId, table.workbenchId),
  ],
);
export const projectDeletions = pgTable(
  "manager_project_deletions",
  {
    accountId: text()
      .notNull()
      .references(() => accounts.id),
    workbenchId: text().notNull(),
    operationId: text().notNull(),
    requestedBy: text().references(() => accounts.id),
    delivery: integer().notNull().default(1),
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    state: text({ enum: ["deleting", "needs-attention", "completed"] }).notNull(),
    completedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.workbenchId] }),
    index("manager_project_deletions_pending")
      .on(table.startedAt, table.operationId)
      .where(sql`${table.state} = 'deleting'`),
  ],
);
// One row for each account that a project moved away from, or is about to. A finished row points at the account that has
// the project now, so a device that knows it in the old place can follow it.
export const projectMoves = pgTable(
  "manager_project_moves",
  {
    fromAccountId: text()
      .notNull()
      .references(() => accounts.id),
    workbenchId: text().notNull(),
    toAccountId: text()
      .notNull()
      .references(() => accounts.id),
    operationId: text().notNull().unique(),
    requestedBy: text().notNull(),
    // A requested move can still be cancelled. A started one always finishes, because the relay can have moved the data.
    state: text({ enum: ["requested", "started", "finished"] }).notNull(),
    requestedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.fromAccountId, table.workbenchId] }),
    index("manager_project_moves_destination").on(table.toAccountId, table.workbenchId),
  ],
);
// Encryption keys for a cloud project's shared space and the owner's personal space. A new generation
// is added whenever a device leaves; older generations stay so older data stays readable.
export const spaceKeys = pgTable(
  "manager_space_keys",
  {
    accountId: text()
      .notNull()
      .references(() => accounts.id),
    workbenchId: text().notNull(),
    space: text({ enum: ["project", "personal"] }).notNull(),
    // An empty owner preserves the stored address of personal-account keys and identifies shared keys.
    ownerId: text().notNull().default(""),
    generation: integer().notNull(),
    secret: text().notNull(),
  },
  (table) => [
    uniqueIndex("manager_space_key_generation").on(
      table.accountId,
      table.workbenchId,
      table.space,
      table.ownerId,
      table.generation,
    ),
    index("manager_space_keys_by_user").on(table.ownerId, table.accountId),
  ],
);
// A device is one client runtime; its environment ID is the device ID. Each login replaces the credential digest.
export const devices = pgTable(
  "manager_devices",
  {
    accountId: text()
      .notNull()
      .references(() => accounts.id),
    id: text().notNull(),
    name: text().notNull(),
    platform: text().notNull(),
    digest: text().notNull(),
    signingKey: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp({ withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.accountId, table.id] }),
    uniqueIndex("manager_devices_digest").on(table.digest),
  ],
);
export const requests = pgTable(
  "manager_requests",
  {
    accountId: text()
      .notNull()
      .references(() => accounts.id),
    id: text().notNull(),
    fingerprint: text().notNull(),
    result: jsonb().$type<Record<string, Json>>().notNull(),
  },
  (table) => [primaryKey({ columns: [table.accountId, table.id] })],
);

// Controller keys that hold signed-in Cloud previews open. Removing the device, disabling the
// account or restoring a snapshot requests revocation in the same transaction. The Workspaces
// API carries it out. No foreign key: a restore deletes devices while their keys await revocation.
export const previewKeys = pgTable(
  "manager_preview_keys",
  {
    keyId: uuid().primaryKey(),
    accountId: text().notNull(),
    deviceId: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    revokeRequestedAt: timestamp({ withTimezone: true }),
    retryAt: timestamp({ withTimezone: true }),
    principalId: uuid().notNull(),
  },
  (table) => [
    index("manager_preview_keys_by_device").on(table.accountId, table.deviceId),
    index("manager_preview_keys_expiry").on(table.expiresAt),
    index("manager_preview_keys_pending")
      .on(table.retryAt, table.revokeRequestedAt)
      .where(sql`${table.revokeRequestedAt} IS NOT NULL`),
  ],
);

// A replacement manager can be missing every mapping, including previews opened after the backup.
export const previewResets = pgTable(
  "manager_preview_resets",
  {
    id: uuid().defaultRandom().primaryKey(),
    accountId: text().notNull(),
    cutoff: timestamp({ withTimezone: true }).notNull().defaultNow(),
    nextAttempt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("manager_preview_resets_due").on(table.nextAttempt)],
);

// Display-only. Never use a GitHub email for ownership, invitation matching or grants.
export const githubProfiles = pgTable("manager_github_profiles", {
  subject: text().primaryKey(),
  email: text().notNull(),
  login: text().notNull(),
});
