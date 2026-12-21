import {
  type ActivityAuthor,
  historicalResourceActivitySchema,
  type PublishResourceActivity,
  publishResourceActivitySchema,
  resourceActivityEntrySchema,
} from "pst-api-contracts";
import { type JsonObject, type ResourceRef, resourceKey } from "pst-api-contracts/extension-kernel";
import { discussionContent } from "../../features/activity/resource-activity-links";
import { localId, recordId } from "../records/identity";
import { createActivityAttachments } from "./activity-attachments";
import { activityEntryLinks } from "./activity-links";
import { activityStateEdit } from "./activity-state";
import type { ActivityChange, ActivityInput, ActivityPreserved } from "./activity-types";
import {
  activityAccepted,
  activityAttachmentId,
  activityBodyAsset,
  activityEntry,
  activityEntryId,
  activityHash,
  activityJson,
  activityScope,
} from "./activity-values";

const cursorFor = (scope: string, after: string) => Buffer.from(JSON.stringify({ scope, after })).toString("base64url");
const afterCursor = (scope: string, cursor?: string) => {
  if (!cursor) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw new Error("Invalid Activity cursor.");
  }
  if (
    !value ||
    typeof value !== "object" ||
    !("scope" in value) ||
    value.scope !== scope ||
    !("after" in value) ||
    typeof value.after !== "string"
  )
    throw new Error("Activity cursor belongs to another resource.");
  return value.after;
};

/** Resource discussions and outcomes live in the project's actual core/activity items. */
export const createCoreResourceActivity = (input: ActivityInput) => {
  const owner = { projectId: input.projectId, ownerId: "core" };
  const records = input.records.forOwner(owner);
  const assets = input.records.forAssets(owner);
  const hydrate = async (value: JsonObject) => {
    const entry = activityEntry(value);
    const asset = activityBodyAsset(value);
    return asset ? { ...entry, body: await new Response(await assets.read(asset)).text() } : entry;
  };
  const read = async (resource: ResourceRef, id: string) => {
    const scope = activityScope(input.projectId, resource);
    const row = await records.get(activityEntryId(id));
    if (!row) throw new Error("Activity entry not found on this resource.");
    if (row.value.scope !== scope || resourceKey(activityEntry(row.value).resource) !== scope)
      throw new Error("Activity entry belongs to another resource.");
    return row;
  };
  const get = async (resource: ResourceRef, id: string) => hydrate((await read(resource, id)).value);
  const append = async (
    resource: ResourceRef,
    raw: PublishResourceActivity,
    author: ActivityAuthor,
    preserved?: ActivityPreserved,
  ) => {
    const body = (preserved?.source ? historicalResourceActivitySchema : publishResourceActivitySchema).parse(raw);
    const scope = activityScope(input.projectId, resource);
    if (
      preserved?.source &&
      (preserved.source.projectId !== input.projectId ||
        !preserved.source.extensionId ||
        !preserved.createdAt ||
        !Number.isFinite(Date.parse(preserved.createdAt)))
    )
      throw new Error("Historical Activity requires its original timestamp and a source in the same project.");
    const request = activityHash(
      activityJson({
        input: body,
        author: { type: author.type, id: author.id, extensionId: author.extensionId },
        preserved,
      }),
    );
    const id = activityHash([scope, body.key, request]);
    const retryKey = activityHash([scope, body.key]);
    const bodyAsset =
      body.body.length > 32000
        ? await assets.stage({
            operationId: `activity:body:${id}`,
            source: new Blob([body.body], { type: "text/markdown" }),
          })
        : undefined;
    const subject = await input.resourceReference?.(resource);
    return input.serial(`activity:${scope}`, async () => {
      const existing = await records.get(activityEntryId(id));
      if (existing) return hydrate(existing.value);
      const previous = await records.query({ kind: "activity", where: { type: "entry", scope, retryKey }, limit: 1 });
      if (previous.rows.length) throw new Error("Activity key was reused with changed content.");
      const { attachments, links, discussion } = await activityEntryLinks(records, resource, body, author, subject);
      const entry = resourceActivityEntrySchema.parse({
        ...discussionContent(body, discussion, preserved?.source),
        id,
        resource,
        author,
        attachments,
        resolved: false,
        createdAt: preserved?.createdAt ?? new Date().toISOString(),
        handoffDeviceId: preserved?.handoffDeviceId,
        origin: preserved?.source ? { resource: preserved.source, createdAt: preserved.createdAt } : undefined,
      });
      activityAccepted(
        await records.commit({
          operationId: `activity:entry:${id}`,
          edits: [
            {
              id: activityEntryId(id),
              kind: "activity",
              replace: activityJson({
                ...entry,
                type: "entry",
                body: bodyAsset ? "" : entry.body,
                bodyAsset: bodyAsset ? { $asset: bodyAsset } : undefined,
                scope,
                retryKey,
                request,
                root: !body.replyToId,
                sourceOwner: preserved?.source?.extensionId ?? "",
                links,
              }),
            },
          ],
        }),
      );
      return get(resource, id);
    });
  };
  const unresolved = async (resource: ResourceRef) => {
    const count = await records.count({
      kind: "activity",
      where: {
        type: "entry",
        scope: activityScope(input.projectId, resource),
        kind: "comment",
        root: true,
        resolved: false,
      },
    });
    if (typeof count !== "number") throw new Error("Invalid Activity count");
    return count;
  };
  const query = async (resource: ResourceRef, options: { cursor?: string; limit?: number } = {}) => {
    const scope = activityScope(input.projectId, resource);
    const limit = options.limit ?? 50;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("Invalid Activity page limit");
    const page = await records.query({
      kind: "activity",
      where: { type: "entry", scope },
      orderBy: "createdAt",
      desc: true,
      limit,
      after: afterCursor(scope, options.cursor),
    });
    return {
      items: await Promise.all(page.rows.map((row) => hydrate(row.value))),
      nextCursor: page.next ? cursorFor(scope, page.next) : null,
      unresolved: await unresolved(resource),
    };
  };
  const update = (resource: ResourceRef, id: string, change: ActivityChange) =>
    input.serial(`activity:${activityScope(input.projectId, resource)}`, async () => {
      const row = await read(resource, id);
      const entry = await hydrate(row.value);
      if (entry.kind !== "comment" || entry.replyToId) throw new Error("Only a root discussion can change state.");
      const next = resourceActivityEntrySchema.parse(change(structuredClone(entry)));
      const { set, unset } = activityStateEdit(entry, next);
      if (!Object.keys(set).length && !unset.length) return entry;
      activityAccepted(
        await records.commit({
          operationId: `activity:state:${activityHash([id, row.rev, set, unset])}`,
          conditional: true,
          observed: row.at,
          edits: [{ id: row.id, kind: "activity", set, unset }],
        }),
      );
      return get(resource, id);
    });
  const hasImportedAttachment = async (resource: ResourceRef, id: string, sourceOwner: string) => {
    const scope = activityScope(input.projectId, resource);
    let after: string | undefined;
    do {
      const page = await input.records.referencePage({
        owner,
        target: recordId("core", activityAttachmentId(id)),
        dir: "in",
        role: "attachment",
        source: { ownerId: "core", kind: "activity" },
        limit: 100,
        after,
      });
      const rows = await records.getMany(page.rows.map((row) => localId("core", row.src)));
      if (
        rows.some(
          (row) =>
            row?.value.type === "entry" &&
            row.value.scope === scope &&
            row.value.sourceOwner === sourceOwner &&
            activityEntry(row.value).origin?.resource.projectId === input.projectId,
        )
      )
        return true;
      if (page.next && page.next === after) throw new Error("Activity reference page did not advance");
      after = page.next ?? undefined;
    } while (after);
    return false;
  };
  return {
    get,
    append,
    query,
    unresolved,
    update,
    hasImportedAttachment,
    resolve: (resource: ResourceRef, id: string, resolved: boolean) =>
      update(resource, id, (entry) => ({ ...entry, resolved })),
    ...createActivityAttachments(input, records, assets),
    async includesResource(resource: ResourceRef, ids: string[]) {
      const scope = activityScope(input.projectId, resource);
      const rows = await records.getMany(ids);
      // A removed entry no longer carries its old scope. Refresh conservatively.
      return rows.some((row) => !row || row.value.scope === scope);
    },
    watchEntries(listener: (ids?: string[]) => void) {
      return input.records.subscribeSpaceChanges(input.projectId, (event, ids) => {
        if (event.space.type !== "project") return;
        if (event.origin === "reset") return listener();
        if (!event.kinds.includes("core/activity")) return;
        if (!ids.length) return listener();
        const entries = ids.filter((id) => id.startsWith("core:activity:entry:")).map((id) => localId("core", id));
        if (entries.length) listener(entries);
      });
    },
  };
};
