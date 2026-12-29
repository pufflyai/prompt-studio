import {
  defineCommand,
  defineCommandPaletteResource,
  defineResourceKind,
  type ExtensionContextBase,
  l10n,
  params,
  type ResourceRef,
  resourceKey,
} from "@pstdio/sdk/extensions";
import { deployedName, workspaceAccess } from "../deployed-controller";
import {
  cloudMachineResourceId,
  deployedInstanceTarget,
  deployedMachinePageRef,
  runnerMachineResourceId,
} from "../lab-navigation";
import { deployedMachineKind } from "../resources";
import { type RunnerBinding, runnerKey } from "./cloud-runner";
import { changed } from "./events";
import { isPreviewRunning, listRunningPreviews, readPreviews, readWorkspacePreview } from "./preview-record";
import type { RunRecord } from "./runs";

type Context = Pick<ExtensionContextBase, "extensionId" | "projectId">;

const kindId = "preview";
const icon = "monitor";

export const previewResource = (ctx: Context, record: RunRecord) => ({
  type: kindId,
  id: record.runId,
  extensionId: ctx.extensionId,
  projectId: ctx.projectId,
  label: record.name ?? "Preview",
  icon,
});

async function previewParent(ctx: ExtensionContextBase) {
  const [settings, access] = await Promise.all([ctx.settings.all(), workspaceAccess(ctx).catch(() => undefined)]);
  return deployedInstanceTarget(ctx, deployedName(settings, access));
}
type PreviewParent = Awaited<ReturnType<typeof previewParent>>;

// Links keep only this ID. The workspace page asks Cloud for the app address when someone opens it.
async function previewTarget(ctx: ExtensionContextBase, record: RunRecord, parent: PreviewParent) {
  if (!isPreviewRunning(record)) return;
  const binding = await ctx.storage.get<RunnerBinding>(runnerKey(record.runId));
  return {
    kind: "page" as const,
    page: deployedMachinePageRef,
    resource: {
      type: deployedMachineKind.id,
      extensionId: ctx.extensionId,
      projectId: ctx.projectId,
      id: binding
        ? cloudMachineResourceId(binding.account, record.environmentId)
        : runnerMachineResourceId(record.environmentId),
      label: record.name,
      icon: "bot",
      metadata: { projectPreview: true, canStop: true },
    },
    parent,
  };
}

export const resolvePreviews = defineCommand({
  id: "previews.resolve",
  title: l10n("remote-testing.resolve-previews", "Resolve previews"),
  params: { resources: params.json<ResourceRef[]>() },
  async run(ctx, input) {
    const ids = (input.resources ?? []).flatMap((ref) => (ref.type === kindId ? [ref.id] : []));
    const [records, parent] = await Promise.all([readPreviews(ctx.storage, ids), previewParent(ctx)]);
    return Promise.all(
      records.map(async (record) => ({
        resource: previewResource(ctx, record),
        target: await previewTarget(ctx, record, parent),
      })),
    );
  },
});

export const openPreviewResource = defineCommand({
  id: "previews.resolve-opening",
  title: l10n("remote-testing.open-preview-workspace", "Open preview workspace"),
  async run(ctx) {
    if (ctx.resource?.type !== kindId) return null;
    const [record] = await readPreviews(ctx.storage, [ctx.resource.id]);
    return (record && (await previewTarget(ctx, record, await previewParent(ctx)))) ?? null;
  },
});

export const previewKind = defineResourceKind({
  id: kindId,
  label: l10n("remote-testing.preview", "Preview"),
  icon,
  resolveMany: resolvePreviews.ref,
});

export const previewResources = defineCommandPaletteResource({
  id: "previews",
  title: l10n("remote-testing.running-previews", "Running previews"),
  resourceKind: previewKind.ref,
  refreshEvents: [changed],
  async query(ctx, input) {
    const terms = (input.query ?? "").trim().toLowerCase().split(/\s+/);
    const matches = (await listRunningPreviews(ctx.storage))
      .filter((record) => terms.every((term) => `${record.name} ${record.runId}`.toLowerCase().includes(term)))
      .slice(0, input.limit);
    const parent = await previewParent(ctx);
    const items = await Promise.all(
      matches.map(async (record) => {
        const { id, label } = previewResource(ctx, record);
        const target = await previewTarget(ctx, record, parent);
        return target ? [{ id, label, icon, target }] : [];
      }),
    );
    return { items: items.flat() };
  },
});

/** Link a preview once. A saved link keeps its role and metadata. */
export async function addPreviewLink(ctx: ExtensionContextBase, from: ResourceRef, record: RunRecord) {
  const resource = previewResource(ctx, record);
  let cursor: string | undefined;
  do {
    const page = await ctx.resources.queryAnchors({ resource: from, direction: "outgoing", limit: 100, cursor });
    if (page.items.some(({ target }) => resourceKey(target) === resourceKey(resource))) return resource;
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  await ctx.resources.addAnchors(from, [{ ...resource, role: "context" }]);
  return resource;
}

export const sessionResource = (ctx: Context, id: string): ResourceRef => ({
  type: "session",
  id,
  extensionId: "pstdio",
  projectId: ctx.projectId,
});

export const linkPreview = defineCommand({
  id: "preview.link",
  title: l10n("remote-testing.link-preview", "Link a preview"),
  cli: {
    description: l10n(
      "remote-testing.link-a-preview-to-a-ticket-session-or-other-resource",
      "Link a preview to a ticket, session or other resource. Without --from, link it to the calling session.",
    ),
  },
  mutating: true,
  params: {
    workspaceId: params.text({ label: l10n("remote-testing.preview-workspace-id", "Preview workspace ID") }),
    runId: params.text({ label: l10n("remote-testing.run-id", "Run ID") }),
    // ResourceRef JSON for the ticket, session or other resource that gets the link.
    from: params.json<ResourceRef>(),
    // pst fills this from the calling agent's session.
    sessionId: params.text({ label: l10n("remote-testing.calling-session", "Calling session") }),
  },
  async run(ctx, input) {
    const from = input.from ?? (input.sessionId ? sessionResource(ctx, input.sessionId) : undefined);
    if (!from?.type || !from.id) throw new Error("Pass --from with the ticket, session or other resource to link.");
    if (from.projectId && from.projectId !== ctx.projectId) throw new Error("Link a resource from this project.");
    const record = input.runId
      ? (await readPreviews(ctx.storage, [input.runId]))[0]
      : input.workspaceId && (await readWorkspacePreview(ctx.storage, input.workspaceId));
    if (!record) throw new Error("Unknown preview. Pass the --workspace-id or --run-id that preview run returned.");
    return { resource: await addPreviewLink(ctx, from, record) };
  },
});
