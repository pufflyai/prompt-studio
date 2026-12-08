import { Button, Code, HStack, Stack, Text } from "@chakra-ui/react";
import { resourceKey } from "@pstdio/sdk/extensions";
import {
  createWorkbench,
  type ResourceRef,
  type WorkbenchPanelRegion,
} from "pstdio-dashboard/workbench-source/model/index.ts";

const guidePlacementId = "host.resource-guide";
const openNextGuideCommandId = "host.resource-guide.open-next";
const guides = [
  {
    type: "guide",
    id: "getting-started",
    label: "Getting started",
  },
  {
    type: "guide",
    id: "views",
    label: "Views and placements",
  },
  {
    type: "guide",
    id: "resources",
    label: "Resource identity",
  },
] as const satisfies readonly ResourceRef[];
export const createResourceWorkbench = () => {
  const workbench = createWorkbench();
  workbench.registerModule({
    id: "host.resource-guide",
    activate(ctx) {
      const nextGuide = () => {
        const openGuides = new Set(
          Object.values(ctx.layout.getLayout().regions)
            .flatMap((region) => region.widgets)
            .filter(
              (widget) =>
                widget.placementIdentity?.kind === "shell" && widget.placementIdentity.placementId === guidePlacementId,
            )
            .map((widget) => resourceKey(widget.resource)),
        );
        return guides.find((guide) => !openGuides.has(resourceKey(guide)));
      };
      const openGuide = (resource: ResourceRef, region?: WorkbenchPanelRegion) =>
        ctx.shellPlacements.openPlacement({
          placementId: guidePlacementId,
          resource,
          title: resource.label,
          open: "pin",
          region,
        });
      ctx.resources.registerKind({ kind: "guide", label: "Guide", icon: "BookOpen" });
      ctx.views.registerView({
        id: guidePlacementId,
        title: "Open another guide",
        body: {
          kind: "react",
          render: ({ instance }) => (
            <Stack h="full" gap="sm" p="lg" bg="bg">
              <Text textStyle="heading/M/semibold">{instance.resource?.label}</Text>
              <Text color="fg.muted">
                Each button sends a different resource to the same placement. Reopening a guide selects its existing
                tab.
              </Text>
              <Code alignSelf="flex-start">{resourceKey(instance.resource)}</Code>
              <HStack gap="sm" flexWrap="wrap" pt="sm">
                {guides.map((guide) => (
                  <Button key={resourceKey(guide)} size="sm" variant="outline" onClick={() => openGuide(guide)}>
                    Open {guide.label}
                  </Button>
                ))}
              </HStack>
              <Text color="fg.muted" textStyle="paragraph/XS/regular">
                The + button opens the next closed guide. It disappears when all three guides are open.
              </Text>
            </Stack>
          ),
        },
      });
      ctx.commands.registerCommand(
        {
          id: openNextGuideCommandId,
          label: "Open another guide",
          category: "Guides",
          icon: "BookOpen",
        },
        {
          isEnabled: () => Boolean(nextGuide()),
          execute: (_args, context) => {
            const guide = nextGuide();
            if (guide) return openGuide(guide, context?.region);
          },
        },
      );
      ctx.shellPlacements.registerPlacement({
        id: guidePlacementId,
        item: {
          kind: "binding",
          binding: {
            kinds: [
              {
                kind: "resource-kind",
                id: "guide",
              },
            ],
            view: {
              kind: "view",
              id: guidePlacementId,
            },
            cardinality: "many",
            add: { kind: "command", target: { command: { kind: "command", id: openNextGuideCommandId } } },
          },
        },
        region: "main",
      });
      openGuide(guides[0]);
    },
  });
  return workbench;
};
