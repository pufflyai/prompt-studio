import {
  defineCommand,
  definePage,
  defineResourceKind,
  defineView,
  type PageRef,
  params,
  type ResourceRef,
  viewDataEvents,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Controls } from "@pstdio/sdk/extensions/components";
import { cleanupPreview } from "./isolation-commands";
import { findPreviewResource, previewResourceRef, previewResourceType } from "./preview-records";

const stopPreviewAction = (generation: string) => `stop:${generation}`;

const previewPageRef: PageRef = { kind: "page", id: "isolated-preview-resource", extensionId: "pstdio.dev" };

const resolvePreviewResources = defineCommand({
  id: "workspace.resolve-preview-resources",
  title: "Resolve isolated preview resources",
  params: { resources: params.json<ResourceRef[]>() },
  async run(ctx, { resources }) {
    const resolved = await Promise.all(
      (resources ?? []).map(async (ref) => {
        const match = await findPreviewResource(ctx, ref);
        if (!match) return [];
        const resource = previewResourceRef(ctx, match.workspaceId, match.resource);
        return [
          {
            resource,
            target: { kind: "page" as const, page: previewPageRef, resource, region: "side" as const },
          },
        ];
      }),
    );
    return resolved.flat();
  },
});

export const isolatedPreviewResource = defineResourceKind({
  id: previewResourceType,
  label: "Isolated preview resource",
  icon: "container",
  resolveMany: resolvePreviewResources.ref,
});

export const isolatedPreviewResourceCommands = [resolvePreviewResources];

export const isolatedPreviewResourceView = defineView({
  id: "isolated-preview-resource",
  title: "Isolated preview resource",
  body: {
    kind: "composed",
    render: () => (
      <Controls
        refreshEvents={[viewDataEvents.resourceAnchorsChanged, viewDataEvents.resourcesChanged]}
        query={async (ctx, { renderer }) => {
          const match = await findPreviewResource(ctx, renderer.resource);
          if (!match) return { params: [{ id: "status", name: "Status", type: "readOnly", value: "Released" }] };
          return {
            params: [
              { id: "kind", name: "Type", type: "readOnly", value: match.label },
              { id: "name", name: "Name", type: "readOnly", value: match.resource.name },
              { id: "docker-context", name: "Docker context", type: "readOnly", value: match.record.dockerContext },
              ...(match.record.state === "cleanup-pending"
                ? [{ id: "status", name: "Status", type: "readOnly" as const, value: "Cleanup pending" }]
                : []),
              {
                id: "preview",
                name: "Preview",
                type: "actions",
                options: [
                  {
                    id: stopPreviewAction(match.record.generation),
                    name: "Stop and clean up this preview",
                    icon: "square",
                  },
                ],
              },
            ],
          };
        }}
        onValueChange={async (ctx, { renderer, controlId, value }) => {
          if (controlId !== "preview") return;
          const match = await findPreviewResource(ctx, renderer.resource);
          if (match && value === stopPreviewAction(match.record.generation))
            await cleanupPreview(ctx, match.workspaceId, match.record.generation);
        }}
      />
    ),
  },
});

export const isolatedPreviewResourcePage = definePage({
  id: "isolated-preview-resource",
  title: "Isolated preview resource",
  path: "isolated-preview-resource",
  icon: "container",
  mode: workbenchModes.project,
  parent: { kind: "page", extensionId: "pstdio.workspaces", id: "workspaces" },
  resource: { kinds: [isolatedPreviewResource.ref] },
  view: isolatedPreviewResourceView.ref,
});
