import { createHash } from "node:crypto";
import { resolveCollectionIndexes } from "pstdio-api-contracts";
import type { ExtensionRecordsApi, StorageRecord } from "pstdio-api-contracts/extension-kernel";
import { z } from "zod";
import type { RouteDeps } from "../deps";
import { restrictedTargetSchema } from "./restricted-targets";

export const restrictionSchema = z.strictObject({
  kind: z.literal("prompt-only-v1"),
  deadline: z.string().datetime(),
  maxOutputBytes: z
    .number()
    .int()
    .min(1)
    .max(16 * 1024),
  qualifiedTarget: restrictedTargetSchema.optional(),
});
export const restrictedAdmissionSchema = z.strictObject({
  projectId: z.string(),
  ownerId: z.string(),
  deviceId: z.string(),
  extensionId: z.string(),
  key: z.string(),
  createdAt: z.string(),
  gcAfter: z.string(),
  sessionId: z.string().optional(),
  fingerprint: z.string().optional(),
  harnessId: z.string().optional(),
  restriction: restrictionSchema.optional(),
  cancelledAt: z.string().optional(),
  completedAt: z.string().optional(),
});
export type RestrictedAdmission = z.infer<typeof restrictedAdmissionSchema>;
/** A reservation alone does not prove that G1 admitted a request. */
export const reservedRestrictedSession = (value: RestrictedAdmission | null) =>
  value?.sessionId && value.restriction ? { sessionId: value.sessionId, restriction: value.restriction } : null;
export type RestrictionDeps = Pick<RouteDeps, "extensionStorageService">;
export const restrictedScopeKey = (identity: {
  project_id: string;
  owner_id: string;
  extension_id: string;
  key: string;
}) =>
  createHash("sha256")
    .update(JSON.stringify([identity.project_id, identity.owner_id, identity.extension_id, identity.key]))
    .digest("hex");

// Core trust metadata uses an un-installable core owner, outside every extension's
// public storage scope. It contains only identities, limits and cancellation fences.
export async function restrictionRecords(deps: RestrictionDeps, projectId: string) {
  const storage = await deps.extensionStorageService.open({ owner: { workbenchId: projectId, extensionId: "pstdio" } });
  return storage.scopedRecords("project", projectId);
}
export function requireRestrictionSave(outcome: { state: string } | null) {
  if (!outcome || !["saved-locally", "synced"].includes(outcome.state))
    throw new Error("Restricted session policy was not durably saved.");
}
export const restrictedNativeKey = (key: string) => `restricted-v1:${createHash("sha256").update(key).digest("hex")}`;
export const admissionRecordKey = (hash: string) => `restricted-admission:${hash}`;
export const policyRecordKey = (sessionId: string) => `restricted-policy:${sessionId}`;
export async function readRestriction(
  deps: Partial<RestrictionDeps>,
  projectId: string | null | undefined,
  sessionId: string,
) {
  if (!projectId || !deps.extensionStorageService) return null;
  const records = await restrictionRecords(deps as RestrictionDeps, projectId);
  const row = await records.read(records.id(policyRecordKey(sessionId)));
  if (!row.exists || row.deleted) return null;
  return { record: row, admission: restrictedAdmissionSchema.parse(row.value) };
}
export async function assertUnrestricted(
  deps: Partial<RestrictionDeps>,
  projectId: string | null | undefined,
  sessionId: string,
) {
  if (await readRestriction(deps, projectId, sessionId))
    throw new Error("This restricted review session is sealed. Start a new ordinary session for further work.");
}
export async function saveRestriction(records: ExtensionRecordsApi, row: StorageRecord, value: RestrictedAdmission) {
  const edit = { recordId: row.recordId, expectedRevision: row.revision, replace: value };
  if (row.exists)
    requireRestrictionSave(await records.commitIfCurrent({ operationId: crypto.randomUUID(), edits: [edit] }));
  else requireRestrictionSave(await records.commit({ operationId: crypto.randomUUID(), edits: [edit] }));
}

export const restrictionRetentionDate = () => new Date(Date.now() + 90 * 86400000).toISOString();
export async function collectRestrictionMetadata(
  deps: RestrictionDeps & { sessionService: RouteDeps["sessionService"] },
  projectId: string,
) {
  const records = await restrictionRecords(deps, projectId);
  await records.defineIndexes(
    resolveCollectionIndexes(
      [
        {
          name: "restricted-metadata",
          keyPrefix: "restricted-",
          fields: {
            gcAfter: { path: ["gcAfter"], type: "string" },
            sessionId: { path: ["sessionId"], type: "string" },
          },
          orderBy: [{ field: "gcAfter", direction: "asc" }],
        },
      ],
      "project",
      projectId,
    ),
  );
  const page = await records.query({
    index: "restricted-metadata",
    where: { field: "gcAfter", op: "lt", value: new Date().toISOString() },
    limit: 50,
    fields: [],
  });
  for (const item of page.records) {
    const row = await records.read(item.recordId);
    if (!row.exists || row.deleted) continue;
    const value = restrictedAdmissionSchema.parse(row.value);
    if (value.gcAfter >= new Date().toISOString()) continue;
    const live = value.sessionId && (await deps.sessionService.get(value.sessionId));
    if (live) await saveRestriction(records, row, { ...value, gcAfter: restrictionRetentionDate() });
    else
      requireRestrictionSave(
        await records.commitIfCurrent({
          operationId: crypto.randomUUID(),
          edits: [{ recordId: row.recordId, expectedRevision: row.revision, deleted: true, asset: null }],
        }),
      );
  }
}
