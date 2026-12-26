import type { CommandContext, ExtensionWorkspace, RecordView } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { agentWorkspaceProvider } from "./agent-workspace";
import { hash } from "./runs";
import { address, newItem, StaleRevision, sameRecord, saveRecords } from "./storage";

const bindingSchema = z.object({
  workspaceId: z.string(),
  retired: z.boolean().optional(),
  identityRevision: z.string().optional(),
  memoryRevision: z.string().optional(),
});
// Only a new dedicated session has a guarded workspace for this exact admission key.
// Routine threads can share a private session and must never inherit steering.
export async function recoveredDedicated(ctx: CommandContext, key: string, sessionId: string) {
  const record = await ctx.storage.records.get(address(ctx.storage.records, `external-workspace:${key}`));
  if (!record) return false;
  const binding = bindingSchema.parse(record.value);
  return !binding.retired && (await ctx.sessions.get(sessionId))?.workspaceId === binding.workspaceId;
}

type Snapshot = { agentId: string; identityRevision: string; memoryRevision: string };

const workspaceUnavailable = () =>
  Object.assign(new Error("The Slack thread workspace is unavailable."), { code: "target_unavailable" });

const setupFailure = (projectId: string, diagnostic?: string | null) => {
  // Workspace setup exposes only the hook diagnostic text. Preserve a reload as a
  // transient refusal so Channels rechecks the receipt and audience on its next pass.
  const failed = `Extension runtime load failed for project ${projectId}`;
  if (diagnostic === failed || diagnostic?.endsWith(` threw: ${failed}`))
    return Object.assign(new Error(failed), { code: "extension_runtime_load_failed" });
  const reload = `Extension runtime load for project ${projectId} was invalidated before it could publish`;
  if (diagnostic === reload || diagnostic?.endsWith(` threw: ${reload}`))
    return Object.assign(new Error(reload), { code: "extension_runtime_generation_stale" });
  return workspaceUnavailable();
};

const pending = (workspace: ExtensionWorkspace) => workspace.initializing || workspace.providerState === "provisioning";

const ready = (workspace: ExtensionWorkspace) =>
  workspace.providerState === "ready" && !workspace.initializing && workspace.rootPath && !workspace.setupError;

function selection(record: RecordView) {
  const binding = bindingSchema.parse(record.value);
  if (binding.retired) throw workspaceUnavailable();
  return { record, id: binding.workspaceId, guard: { recordId: record.id, revision: record.at } };
}

async function cleanUnadmittedFolder(ctx: CommandContext, key: string, id: string) {
  const receipt = await ctx.sessions.submissions.get({ key });
  if (receipt) return receipt;
  try {
    await ctx.workspaces.delete(id);
  } catch {
    // Cleanup can be retried independently of the confirmed refusal.
  }
  return null;
}

export async function retireExternalWorkspace(
  ctx: CommandContext,
  key: string,
  workspace: ReturnType<typeof selection>,
) {
  try {
    await saveRecords(ctx.storage, [
      {
        target: workspace.record,
        set: { "/retired": true },
      },
    ]);
  } catch (error) {
    if (!(error instanceof StaleRevision)) throw error;
    return ctx.sessions.submissions.get({ key });
  }
  // With the binding retired, any queued submission either already has a receipt or fails its guard.
  return cleanUnadmittedFolder(ctx, key, workspace.id);
}

async function provision(ctx: CommandContext, key: string, snapshot: Snapshot) {
  // Each Instructions and memory snapshot gets its own folder, so a retry never finds an outdated one.
  const id = await hash(JSON.stringify([key, snapshot.identityRevision, snapshot.memoryRevision]));
  const anchor = { type: "persistent-agent-run", id, extensionId: ctx.extensionId, projectId: ctx.projectId };
  const lookup = async () =>
    (await ctx.workspaces.query({ anchors: [anchor], limit: 10 })).items.find(
      (workspace) => workspace.providerId === agentWorkspaceProvider,
    );
  const existing = await lookup();
  if (existing) return { workspace: existing, created: false };
  try {
    const workspace = await ctx.workspaces.create({
      providerId: agentWorkspaceProvider,
      shorthandBase: `SUPERVISOR-SLACK-${key.slice(-24)}`,
      anchors: [{ ...anchor, role: "context" }],
      params: snapshot,
    });
    return { workspace, created: true };
  } catch (error) {
    // After a lost create response, bind the folder it made like any other so an edit can retire it.
    const recovered = await lookup().catch(() => undefined);
    if (!recovered) throw error;
    return { workspace: recovered, created: true };
  }
}

const preparing = () => new Error("The Slack thread workspace is still being prepared.");

/** The agent changed after this attempt read it, so a newer attempt owns the thread folder. */
export class SnapshotChanged extends Error {
  override name = "SnapshotChanged";
}

// Reuses a bound folder for the same snapshot, or names an unadmitted folder made before an edit.
async function boundFolder(ctx: CommandContext, key: string, binding: RecordView | undefined, snapshot: Snapshot) {
  if (!binding) return {};
  const bound = selection(binding);
  const { identityRevision, memoryRevision } = bindingSchema.parse(binding.value);
  if (identityRevision !== snapshot.identityRevision || memoryRevision !== snapshot.memoryRevision) {
    // Instructions or memory changed before admission. An admitted request keeps its folder.
    return (await ctx.sessions.submissions.get({ key })) ? { bound } : { outdated: bound.id };
  }
  const saved = await ctx.workspaces.get(bound.id);
  if (saved && ready(saved)) return { bound };
  if (saved && pending(saved)) throw preparing();
  return {};
}

const usable = (workspace: ExtensionWorkspace) => pending(workspace) || ready(workspace);

/**
 * Returns the thread folder for exactly this snapshot. Admission is guarded by both the binding and
 * the agent record, so a folder for other Instructions or memory can never be admitted.
 */
export async function externalWorkspace(ctx: CommandContext, key: string, snapshot: Snapshot, profile: RecordView) {
  const slot = newItem(ctx.storage.records, `external-workspace:${key}`);
  const recordId = slot.id;
  let made: Awaited<ReturnType<typeof provision>> | undefined;
  const discardMine = async (keep?: string) => {
    if (made?.created && made.workspace.id !== keep)
      await ctx.workspaces.delete(made.workspace.id).catch(() => undefined);
  };
  // Each lost binding write means another attempt saved first; choose again from the saved binding.
  for (let attempt = 0; attempt < 3; attempt++) {
    const binding = await ctx.storage.records.get(recordId);
    const { bound, outdated } = await boundFolder(ctx, key, binding, snapshot);
    if (bound) {
      await discardMine(bound.id);
      return bound;
    }
    // Only an attempt holding the current agent may replace a folder made for other revisions.
    if (!sameRecord(profile, await ctx.storage.records.get(profile.id))) {
      await discardMine();
      throw new SnapshotChanged("Supervisor changed before the Slack thread started.");
    }

    // A folder made by a lost write is reused; it belongs to this snapshot.
    made ??= await provision(ctx, key, snapshot);
    const { workspace } = made;
    if (!usable(workspace)) {
      await cleanUnadmittedFolder(ctx, key, workspace.id);
      throw setupFailure(ctx.projectId, workspace.setupError);
    }
    try {
      // A folder still being prepared is bound too, so a later edit can find and remove it.
      await saveRecords(
        ctx.storage,
        [
          {
            target: binding ?? slot,
            replace: { workspaceId: workspace.id, key, ...snapshot },
          },
        ],
        [profile],
      );
    } catch (error) {
      if (!(error instanceof StaleRevision)) throw error;
      continue;
    }
    // Replacing the binding fences admissions guarded by the outdated folder before it is removed.
    if (outdated) await cleanUnadmittedFolder(ctx, key, outdated);
    if (pending(workspace)) throw preparing();
    // The guard is only returned while the binding still names this snapshot's folder.
    const saved = await ctx.storage.records.get(recordId);
    if (saved && bindingSchema.parse(saved.value).workspaceId === workspace.id) return selection(saved);
  }
  throw preparing();
}
