import { parseResourceLink, type ResourceActivityEntry } from "pst-api-contracts";
import type { ResourceRef } from "pst-api-contracts/extension-kernel";
import { resourceKey } from "pst-api-contracts/extension-kernel";
import { apiLogger } from "../../lib/logger";
import { serializeFiles } from "../../services/shared-files/file-state";
import { createResourceLinksApi } from "../extensions/command-environment/resource-links";
import { createScopedSession } from "../extensions/command-environment/session-create";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import { sendSessionFollowUp } from "../sessions/send-session-followup";
import { type resourceActivityAccess, runActivityOwnerCommand } from "./resource-activity-access";
import type { ActivityStore } from "./resource-activity-store";

type HandoffStore = Pick<ActivityStore, "get" | "query" | "update">;

type Access = NonNullable<Awaited<ReturnType<typeof resourceActivityAccess>>>;
const findSession = async (deps: ExtensionsRouteDeps, resource: Access["resource"], id: string) => {
  let cursor: string | undefined;
  do {
    const page = await deps.sessionService.query(resource.projectId, {
      anchor: resource,
      includeArchived: true,
      limit: 100,
      cursor,
    });
    const found = page.rows.find((session) =>
      session.anchors_json.some(
        (anchor) => resourceKey(anchor) === resourceKey(resource) && anchor.metadata?.activityEntryId === id,
      ),
    );
    if (found) return deps.sessionService.get(found.id);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return null;
};
const handoffPrompt = async (
  deps: ExtensionsRouteDeps,
  store: HandoffStore,
  access: Access,
  entry: ResourceActivityEntry,
) => {
  const target = entry.target!;
  const harness = await deps.harnessRegistry.get(target.harnessId, { projectId: access.resource.projectId });
  if (!harness) throw new Error("The selected harness is not enabled for this project.");
  if (!(await harness.listModels?.())?.some((model) => model.id === target.modelId))
    throw new Error("The selected model is not available for this harness.");
  if (!access.declaration?.activityContext) throw new Error("The resource owner does not provide handoff context.");
  const snapshot = (await runActivityOwnerCommand(deps, access.resource, access.declaration.activityContext, {
    resource: access.resource,
  })) as { text?: string };
  if (!snapshot?.text?.trim()) throw new Error("The resource snapshot is unavailable.");
  const comments = (await store.query(access.resource, { limit: 100 })).items.filter((item) => item.kind === "comment");
  const discussion = comments
    .reverse()
    .map((item) => `${item.author.name}: ${item.body}`)
    .join("\n\n");
  const prompt = `Resource: ${JSON.stringify(access.resource)}\n\n${snapshot.text}\n\nRelevant discussion:\n${discussion}\n\nRequested work:\n${entry.body}`;
  return prompt;
};

const handoffReferences = async (store: HandoffStore, entry: ResourceActivityEntry) => {
  const refs = new Map<string, ResourceRef>();
  const collect = (comment: ResourceActivityEntry) => {
    if (!/pst(?:dio)?:\/\/extension-resource\//i.test(comment.body)) return;
    // Only actual Markdown links count. Inline code and fenced examples
    // can contain identical text, including runs of backticks.
    Bun.markdown.render(comment.body, {
      link(label, { href }) {
        const ref = /^#[-\p{L}\p{N}_]+$/u.test(label) ? parseResourceLink(href) : undefined;
        if (
          ref?.extensionId &&
          ref.projectId === entry.resource.projectId &&
          resourceKey(ref) !== resourceKey(entry.resource)
        )
          refs.set(resourceKey(ref), ref);
        return "";
      },
    });
  };
  collect(entry);
  // The prompt excerpt is bounded. References belong to the whole discussion,
  // including replies pushed off the first page before it gained a session.
  let cursor: string | undefined;
  do {
    const page = await store.query(entry.resource, { limit: 100, cursor });
    for (const reply of page.items) {
      if (reply.kind === "comment" && reply.replyToId === entry.id && !reply.sessionId) collect(reply);
    }
    // Replies can share the root timestamp and sort after it by ID.
    if (page.items.some((item) => item.createdAt < entry.createdAt)) break;
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return [...refs.values()];
};
const launch = async (
  deps: ExtensionsRouteDeps,
  store: HandoffStore,
  access: Access,
  entry: ResourceActivityEntry,
  options?: { workspaceId?: string },
) => {
  const existing = await findSession(deps, access.resource, entry.id);
  if (existing && existing.status !== "failed" && existing.status !== "cancelled") return existing.id;
  const prompt = await handoffPrompt(deps, store, access, entry);
  const target = entry.target!;
  if (existing) {
    const linkedWorkspace = await deps.workspaceSessionService.getWorkspaceBySessionId(existing.id);
    const workspace =
      linkedWorkspace ??
      (options?.workspaceId
        ? await deps.workspaceService.get(options.workspaceId)
        : await deps.workspaceService.getDefault(access.resource.projectId));
    if (!workspace || workspace.project_id !== access.resource.projectId)
      throw new Error("Choose an available workspace before retrying.");
    if (!linkedWorkspace) await deps.workspaceSessionService.link(workspace.id, existing.id);
    await sendSessionFollowUp(deps, existing, { prompt, agent: target.harnessId, model: target.modelId });
    return existing.id;
  }
  const session = await createScopedSession(
    deps,
    { projectId: access.resource.projectId },
    {
      title: entry.body
        .replace(/\[(#[-\p{L}\p{N}_]+)\]\(pst(?:dio)?:\/\/extension-resource\/[^\s)[\]]+\)/gu, "$1")
        .slice(0, 100),
      prompt,
      workspaceId: options?.workspaceId,
      harness: { harnessId: target.harnessId, model: target.modelId },
      anchors: [
        { ...access.resource, role: "primary", metadata: { ...access.resource.metadata, activityEntryId: entry.id } },
      ],
    },
  );
  return session.id;
};

const linkDiscussion = async (
  deps: ExtensionsRouteDeps,
  store: HandoffStore,
  entry: ResourceActivityEntry,
  sessionId: string,
) => {
  const projectId = entry.resource.projectId!;
  const links = createResourceLinksApi(deps, { projectId });
  const source = { projectId, extensionId: "pstdio", type: "session", id: sessionId };
  let failed = false;
  for (const target of await handoffReferences(store, entry)) {
    try {
      await links.addAnchors(source, [target], true);
    } catch (err) {
      failed = true;
      apiLogger.warn({ err, event: "activity.handoff.reference_skipped" }, "Could not link Activity reference");
    }
  }
  if (failed)
    throw new Error("Some references could not be linked. Retry to link them without starting another session.");
};
export const handoffResourceActivity = (
  deps: ExtensionsRouteDeps,
  store: HandoffStore,
  access: Access,
  id: string,
  options?: { workspaceId?: string },
) =>
  serializeFiles(`activity-handoff:${resourceKey(access.resource)}:${id}`, async () => {
    const entry = await store.get(access.resource, id);
    if (entry.kind !== "comment" || entry.replyToId || !entry.target)
      throw new Error("Choose one harness and model on a root comment before confirming a handoff.");
    if (entry.handoffDeviceId !== (await deps.environmentService.get()).environmentId)
      throw new Error("This handoff belongs to another device. Retry on the device where it was created.");
    if (entry.sessionId && !entry.handoffError) return entry;
    let sessionId = entry.sessionId;
    try {
      if (!sessionId) {
        sessionId = await launch(deps, store, access, entry, options);
        // Publishing a reply takes its session from the parent in a transaction.
        // Establish that boundary before reading replies, even if linking is interrupted.
        await store.update(access.resource, id, (current) => ({
          ...current,
          sessionId,
          handoffError: "Session started. Reference linking is not yet complete.",
        }));
      }
      await linkDiscussion(deps, store, entry, sessionId);
    } catch (error) {
      const saved = await store.update(access.resource, id, (current) => ({
        ...current,
        sessionId,
        handoffError: error instanceof Error ? error.message : String(error),
      }));
      if (sessionId) return saved;
      throw error;
    }
    return store.update(access.resource, id, (current) => ({ ...current, sessionId, handoffError: undefined }));
  });
