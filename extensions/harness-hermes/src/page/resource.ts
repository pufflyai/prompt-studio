import {
  defineCommand,
  defineResourceKind,
  type ExtensionContextBase,
  l10n,
  params,
  type ResourceRef,
  type ResourceResolution,
} from "@pstdio/sdk/extensions";

/** One Hermes per project. Its Activity shows every exchange Hermes had, from any entry point. */
export const HERMES_RESOURCE_ID = "project";
export const hermesPageRef = { kind: "page" as const, id: "hermes" };

export const hermesResource = (ctx: Pick<ExtensionContextBase, "projectId" | "extensionId">): ResourceRef => ({
  type: "hermes",
  id: HERMES_RESOURCE_ID,
  projectId: ctx.projectId,
  extensionId: ctx.extensionId,
  label: "Hermes",
  icon: "feather",
});

export const resolveHermesResourcesCommand = defineCommand({
  id: "resolve-hermes-resources",
  title: "Resolve Hermes resources",
  params: { resources: params.json<ResourceRef[]>() },
  run(ctx, input) {
    return (input.resources ?? []).flatMap<ResourceResolution>((resource) =>
      resource.type === "hermes" && resource.id === HERMES_RESOURCE_ID
        ? [{ resource: hermesResource(ctx), target: { kind: "page", page: hermesPageRef } }]
        : [],
    );
  },
});

export const hermesResourceKind = defineResourceKind({
  id: "hermes",
  activity: { comments: true, changes: true },
  label: l10n("resourceKinds.hermes.label", "Hermes"),
  icon: "feather",
  resolveMany: resolveHermesResourcesCommand.ref,
});

/** Tickets and sessions an entry is about, shown as chips on the Activity entry. */
export const activityLinks = (
  ctx: Pick<ExtensionContextBase, "projectId">,
  input: { ticketId?: string; ticket?: string; sessionId?: string; sessionLabel?: string },
): ResourceRef[] => [
  ...(input.ticketId
    ? [
        {
          type: "ticket",
          id: input.ticketId,
          projectId: ctx.projectId,
          extensionId: "pstdio.planner",
          ...(input.ticket ? { label: input.ticket } : {}),
        },
      ]
    : []),
  ...(input.sessionId
    ? [
        {
          type: "session",
          id: input.sessionId,
          projectId: ctx.projectId,
          extensionId: "pstdio",
          label: input.sessionLabel ?? "Session",
        },
      ]
    : []),
];
