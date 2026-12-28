import { type SQL, sql } from "drizzle-orm";
import type { ResourceRef } from "pst-api-contracts/extension-kernel";
import type { StorageOwner } from "pst-sync";
import { dialectExpression } from "../../db/sqlite/dialect";
import { legacyResourceOwner } from "../legacy-resource-links";
import { workspaceAnchorCondition } from "../sessions/workspace-anchor-query";
import { storageOwnerKey } from "./storage-owner-key";

type Login = { accountId: string; deviceId: string };

export const personalAnchorCondition = (projectId: string, anchor: ResourceRef, value: SQL) => {
  let legacyOwner: string | undefined;
  try {
    legacyOwner = legacyResourceOwner({ type: anchor.type, id: anchor.id });
  } catch {
    /* New resource kinds require an explicit owner. */
  }
  const explicit = sql`coalesce(${value}->'anchors_json', '[]'::jsonb) @> ${JSON.stringify([
    { type: anchor.type, id: anchor.id, ...(anchor.extensionId ? { extensionId: anchor.extensionId } : {}) },
  ])}::jsonb`;
  const legacy =
    anchor.extensionId && anchor.extensionId === legacyOwner
      ? sql`exists (select 1 from jsonb_array_elements(coalesce(${value}->'anchors_json', '[]'::jsonb)) ref
      where ref->>'type' = ${anchor.type} and ref->>'id' = ${anchor.id} and coalesce(ref->>'extensionId', '') = '')`
      : sql`false`;
  return sql`(${anchor.projectId ? sql`${projectId} = ${anchor.projectId}` : sql`true`} and ${dialectExpression(sql`(${explicit} or ${legacy})`, sql`EXISTS (SELECT 1 FROM json_each(${value},'$.anchors_json') ref WHERE ref.value->>'type'=${anchor.type} AND ref.value->>'id'=${anchor.id} ${anchor.extensionId ? sql`AND coalesce(nullif(ref.value->>'extensionId',''),${legacyOwner ?? null})=${anchor.extensionId}` : sql``})`)})`;
};

/** Keep private workspace relations scoped to the signed-in account before selecting their sessions. */
export const personalWorkspaceSessionCondition = (
  owner: StorageOwner,
  login: Login,
  anchor: ResourceRef,
  sessionId: SQL,
) =>
  sql`${sessionId} in (select links.value->>'session_id' from history_rows links
    where links.owner_id = ${storageOwnerKey(owner)}
      and links.kind = 'workspace_sessions'
      and links.value->'device'->>'ownerId' = ${login.accountId}
      and links.value->'device'->>'id' <> ${login.deviceId}
      and links.value->>'workspace_id' in (
        select w.value->>'id' from history_rows w
        where w.owner_id = ${storageOwnerKey(owner)} and w.kind = 'workspaces'
          and w.value->'device'->>'ownerId' = ${login.accountId}
          and w.value->'device'->>'id' <> ${login.deviceId}
          and w.value->>'project_id' = ${owner.workbenchId}
          and ${dialectExpression(sql`coalesce(w.value->>'archived', 'false') = 'false'`, sql`NOT coalesce(w.value->>'archived',0)`)} and w.value->>'deleted_at' is null
          and (${personalAnchorCondition(owner.workbenchId, anchor, sql`w.value`)}
            or ${workspaceAnchorCondition(owner.workbenchId, anchor, sql`select w.value->>'id'`)})
        union
        select w.id from workspaces w where w.project_id = ${owner.workbenchId}
          and w.archived = false and w.deleted_at is null
          and ${workspaceAnchorCondition(owner.workbenchId, anchor, sql`select w.id`)}
      ))`;
