import { defineCommand, defineResourceKind, l10n, params, type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import { previewDeadline } from "../cloud-preview";

const kindId = "preview";
const icon = "monitor";

// The ID is the signed-in web address. It grants no access and names its own deadline.
const targetFor = ({ id }: ResourceRef) => {
  const deadline = previewDeadline(id);
  return deadline && deadline > Date.now() ? { kind: "href" as const, href: id } : undefined;
};

export const resolvePreviews = defineCommand({
  id: "previews.resolve",
  title: l10n("remote-testing.resolve-previews", "Resolve previews"),
  params: { resources: params.json<ResourceRef[]>() },
  async run(_ctx, input) {
    return (input.resources ?? []).flatMap((ref) => {
      if (ref.type !== kindId || !previewDeadline(ref.id)) return [];
      const target = targetFor(ref);
      // Open lists refresh live links, so a link stops opening soon after its deadline.
      const metadata = { ...ref.metadata, liveStatus: Boolean(target) };
      return [{ resource: { ...ref, label: ref.label ?? "Cloud preview", icon, metadata }, target }];
    });
  },
});

export const openPreviewLink = defineCommand({
  id: "previews.resolve-opening",
  title: l10n("remote-testing.open-preview", "Open preview"),
  async run(ctx) {
    return (ctx.resource?.type === kindId && targetFor(ctx.resource)) || null;
  },
});

export const previewKind = defineResourceKind({
  id: kindId,
  label: l10n("remote-testing.preview", "Preview"),
  icon,
  resolveMany: resolvePreviews.ref,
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
    url: params.text({
      label: l10n("remote-testing.preview-url", "Preview URL from preview open"),
      required: true,
    }),
    name: params.text({ label: l10n("remote-testing.preview-title", "Name shown on the link") }),
    // ResourceRef JSON for the ticket, session or other resource that gets the link.
    from: params.json<ResourceRef>(),
    // pst fills this from the calling agent's session.
    sessionId: params.text({ label: l10n("remote-testing.calling-session", "Calling session") }),
  },
  async run(ctx, { url, name, from: source, sessionId }) {
    const from =
      source ??
      (sessionId ? { type: "session", id: sessionId, extensionId: "pstdio", projectId: ctx.projectId } : undefined);
    if (!from?.type || !from.id) throw new Error("Pass --from with the ticket, session or other resource to link.");
    if (from.projectId && from.projectId !== ctx.projectId) throw new Error("Link a resource from this project.");
    const deadline = previewDeadline(url);
    if (!deadline) throw new Error("Use the signed-in URL that preview open returns.");
    if (deadline <= Date.now()) throw new Error("This preview has ended. Start a new one.");
    const resource = {
      type: kindId,
      id: url,
      extensionId: ctx.extensionId,
      projectId: ctx.projectId,
      label: name?.trim().slice(0, 120) || "Cloud preview",
      icon,
    };
    // A saved link keeps its role and metadata.
    let cursor: string | undefined;
    do {
      const page = await ctx.resources.queryAnchors({ resource: from, direction: "outgoing", limit: 100, cursor });
      const saved = page.items.find(({ target }) => resourceKey(target) === resourceKey(resource));
      if (saved) return { resource: saved.target };
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    await ctx.resources.addAnchors(from, [{ ...resource, role: "context" }]);
    return { resource };
  },
});
