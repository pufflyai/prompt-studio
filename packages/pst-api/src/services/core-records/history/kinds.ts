import { sessionSchema, workspaceSchema } from "pst-api-contracts";
import type { RecordKindDeclarations } from "pst-api-contracts/extension-kernel";
import { z } from "zod";
import { sharedQueueRecordSchema } from "../../personal-history/queue-snapshot";
import { personalSessionSchema } from "../../personal-history/record-schemas";
import { transcriptSchema } from "./transcript";

const source = {
  projectId: z.string().min(1),
  // Opaque JSON.stringify([managerOrigin, accountId]); composition maps the account for device responses.
  userId: z.string().min(1),
  deviceId: z.string().min(1),
  entityId: z.string().min(1),
  revision: z.number().int().positive().safe(),
};
const ordered = { updatedAt: z.string(), archived: z.boolean() };

export const historySessionSchema = z
  .object({
    ...source,
    ...ordered,
    workspaceId: z.string().nullable(),
    // App-row snapshots exclude references; the relation owner independently manages /links.
    row: sessionSchema.omit({ anchors_json: true, device: true }).extend({
      approval_requests: personalSessionSchema.shape.approval_requests
        .unwrap()
        .element.extend({ toolInput: z.json() })
        .array()
        .optional(),
    }),
    transcript: transcriptSchema.nullable(),
  })
  .refine(
    (value) =>
      value.row.id === value.entityId &&
      value.row.project_id === value.projectId &&
      (value.row.workspace_id ?? null) === value.workspaceId,
    "History session does not match its source",
  );
export const historyWorkspaceSchema = z
  .object({
    ...source,
    ...ordered,
    row: workspaceSchema.omit({ anchors_json: true, device: true }),
    startupLog: transcriptSchema.nullable(),
  })
  .refine(
    (value) => value.row.id === value.entityId && value.row.project_id === value.projectId,
    "History workspace does not match its source",
  );
export const historyQueueSchema = z.object({
  ...source,
  requests: sharedQueueRecordSchema.shape.requests,
});

const orderedIndexes = [
  { equality: ["/projectId"], orderBy: ["/updatedAt"] },
  { equality: ["/projectId", "/deviceId"], orderBy: ["/updatedAt"] },
  { equality: ["/projectId", "/archived"], orderBy: ["/updatedAt"] },
  { equality: ["/projectId", "/deviceId", "/archived"], orderBy: ["/updatedAt"] },
];

/** Relative names are registered once by the core Records kind aggregator. */
export const historyKinds = {
  "history-session": {
    refs: "links",
    indexes: [
      ...orderedIndexes,
      { equality: ["/projectId", "/workspaceId"], orderBy: ["/updatedAt"] },
      { equality: ["/projectId", "/workspaceId", "/archived"], orderBy: ["/updatedAt"] },
      { equality: ["/projectId", "/workspaceId", "/deviceId"], orderBy: ["/updatedAt"] },
      { equality: ["/projectId", "/workspaceId", "/deviceId", "/archived"], orderBy: ["/updatedAt"] },
    ],
  },
  "history-workspace": { indexes: orderedIndexes, refs: "links" },
  "history-queue": {},
} as const satisfies RecordKindDeclarations;
