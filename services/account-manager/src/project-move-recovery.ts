import { asc } from "drizzle-orm";
import { canonicalJson, identitySchema } from "pst-sync-contracts";
import { z } from "zod";
import type { ManagerTransaction } from "./database";
import { projectClears, type teams, type workbenches } from "./schema";
import { teamNameSchema } from "./teams";

export const projectClearSnapshotSchema = z.array(
  z.strictObject({
    accountId: identitySchema,
    workbenchId: identitySchema,
    operationId: identitySchema,
    dueAt: z.iso.datetime(),
  }),
);

export const workbenchSnapshotSchema = z.array(
  z.strictObject({ accountId: identitySchema, id: identitySchema, movedFrom: z.array(identitySchema).optional() }),
);
export const teamSnapshotSchema = z.array(
  z.strictObject({
    accountId: identitySchema,
    name: teamNameSchema,
    membersOpenAllProjects: z.literal(true).optional(),
  }),
);

export const captureProjectClears = async (transaction: ManagerTransaction) => {
  const rows = await transaction
    .select()
    .from(projectClears)
    .orderBy(asc(projectClears.accountId), asc(projectClears.workbenchId));
  return rows.length ? { projectClears: rows.map((row) => ({ ...row, dueAt: row.dueAt.toISOString() })) } : {};
};

/** Returns whether a project moved away from a place, so an older snapshot cannot put it back there. */
export const restoreProjectClears = async (
  transaction: ManagerTransaction,
  snapshot: z.infer<typeof projectClearSnapshotSchema> = [],
) => {
  for (const row of snapshot)
    await transaction
      .insert(projectClears)
      .values({ ...row, dueAt: new Date(row.dueAt) })
      .onConflictDoNothing();
  const rows = await transaction.select().from(projectClears);
  const left = new Set(rows.map((row) => canonicalJson([row.accountId, row.workbenchId])));
  return (accountId: string, workbenchId: string) => left.has(canonicalJson([accountId, workbenchId]));
};

// Defaults stay out of a snapshot, so an older account manager can still restore one that does not use them.
export const snapshotWorkbench = ({ movedFrom, ...row }: typeof workbenches.$inferSelect) => ({
  ...row,
  ...(movedFrom.length && { movedFrom }),
});
export const snapshotTeam = ({ membersOpenAllProjects, ...row }: typeof teams.$inferSelect) => ({
  ...row,
  ...(membersOpenAllProjects && { membersOpenAllProjects }),
});
