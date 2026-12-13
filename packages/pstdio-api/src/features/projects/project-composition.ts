import { type ProjectComposition, projectCompositionSchema, type ResourceRef } from "pstdio-api-contracts";
import defaults from "../../../files/default-project-composition.json";
import type { ExtensionsRouteDeps } from "../extensions/deps";

export const announceProjectCompositionChange = (deps: ExtensionsRouteDeps, projectId: string) => {
  deps.extensionRuntimeCatalog.invalidate({ projectId, reason: "runtime_refresh" });
  deps.eventBus.emit("extension_events", "set", {
    id: crypto.randomUUID(),
    projectId,
    eventId: "pstdio.event.project-composition-changed",
  });
};

const isWorkspaceRelatedResources = ({ resourceKind }: ProjectComposition["resourceOpeners"][number]) =>
  resourceKind.extensionId === "pstdio.workspaces" && resourceKind.id === "workspace-related-resources";

const workspaceRelatedResourcesOpener = projectCompositionSchema
  .parse(defaults)
  .resourceOpeners.find(isWorkspaceRelatedResources);

export const resolveWorkspaceRelatedResourcesOpener = (composition: ProjectComposition, resource: ResourceRef) => {
  const kind = workspaceRelatedResourcesOpener?.resourceKind;
  if (!kind || kind.extensionId !== resource.extensionId || kind.id !== resource.type) return undefined;
  const { resourceOpeners } = composition;
  const usesWorkspacesAutomaticOpenings = resourceOpeners.some(
    ({ resourceKind, relatedOpenings }) =>
      resourceKind.extensionId === "pstdio" &&
      resourceKind.id === "workspace" &&
      relatedOpenings?.extensionId === "pstdio.workspaces" &&
      relatedOpenings.id === "related-openings",
  );
  // Saved compositions can opt into Workspaces' automatic results before this kind existed.
  return usesWorkspacesAutomaticOpenings ? workspaceRelatedResourcesOpener : undefined;
};

export const readProjectComposition = async (
  deps: Pick<ExtensionsRouteDeps, "projectInfoService">,
  projectId: string,
) => {
  const info = await deps.projectInfoService.read(projectId);
  if (info.composition === undefined) return projectCompositionSchema.parse(defaults);
  const empty = () => projectCompositionSchema.parse({ defaultPage: null, resourceOpeners: [] });
  let value: unknown;
  try {
    value = JSON.parse(info.composition);
  } catch (error) {
    if (error instanceof SyntaxError) return empty();
    throw error;
  }
  const parsed = projectCompositionSchema.safeParse(value);
  // Synced bytes remain intact so a compatible peer or a later explicit edit can recover them.
  return parsed.success ? parsed.data : empty();
};
