import type { WorkbenchExtensionKanbanRendererRecord } from "pstdio-api-contracts";
import type { WorkbenchModuleContribution } from "pstdio-dashboard/workbench-source/model/index.ts";
import { registerWorkbenchExtensionKanbanRenderers } from "pstdio-dashboard/workbench-source/public/extensions.ts";

const attributes = [
  {
    id: "status",
    label: "Status",
    type: {
      kind: "enum" as const,
      options: [
        { value: "draft", label: "Draft", color: "orange" },
        { value: "published", label: "Published", color: "green" },
      ],
    },
    groupable: true,
  },
  {
    id: "contributors",
    label: "Contributors",
    type: { kind: "string" as const },
    displayable: true,
    display: { kind: "badge-list" as const, itemsAttributeId: "contributorItems" },
  },
];
const rows = [
  {
    id: "soup",
    title: "Roasted tomato soup",
    attributes: {
      status: "draft",
      season: "Summer",
      contributors: "ada",
      contributorItems: [
        {
          id: "ada",
          label: "Ada",
          icon: "UserRound",
          resource: { type: "contributor", id: "ada", label: "Ada" },
        },
      ],
    },
  },
  {
    id: "bread",
    title: "Seeded rye bread",
    attributes: {
      status: "published",
      season: "Winter",
      contributors: "sam",
      contributorItems: [
        { id: "sam", label: "Sam", icon: "ChefHat" },
        { id: "lee", label: "Lee", icon: "ChefHat" },
      ],
    },
  },
];
const defaultSettings = {
  viewMode: "board" as const,
  columnGrouping: "status",
  rowGrouping: "none",
  displayProperties: ["contributors"],
};
const configuredRecord = {
  id: "recipes-configured",
  extensionId: "example.recipes",
  title: "Recipe rules supplied by the extension",
  queryHandlerId: "recipes.configured.query",
  attributes: [
    ...attributes,
    {
      id: "season",
      label: "Season",
      type: { kind: "string" as const },
      displayable: true,
      display: { kind: "portrait-stack", itemsAttributeId: "seasonItems" },
    },
  ],
  defaultSettings: { ...defaultSettings, displayProperties: ["contributors", "season"] },
} satisfies WorkbenchExtensionKanbanRendererRecord;
const fallbackRecord = {
  id: "recipes-fallback",
  extensionId: "example.recipes",
  title: "Status colors with no board rules",
  queryHandlerId: "recipes.fallback.query",
  attributes,
  defaultSettings,
} satisfies WorkbenchExtensionKanbanRendererRecord;
export const createGenericCollectionRendererModule = (): WorkbenchModuleContribution => ({
  id: "generic-collection-renderer.story",
  activate(ctx) {
    registerWorkbenchExtensionKanbanRenderers(
      {
        projectId: "story-project",
        workbench: ctx,
        executeCommand: (commandId) => ({
          rows,
          ...(commandId === configuredRecord.queryHandlerId
            ? {
                boardColumnConfigs: {
                  draft: { color: "yellow", canCreate: true },
                  published: { color: "teal", canCreate: false },
                },
              }
            : {}),
        }),
      },
      [configuredRecord, fallbackRecord],
    );
    ctx.shellPlacements.registerPlacement({
      id: "recipes-configured-panel",
      item: {
        kind: "view",
        presence: "fixed",
        view: {
          kind: "view",
          id: configuredRecord.id,
        },
      },
      region: "main",
    });
    ctx.shellPlacements.registerPlacement({
      id: "recipes-fallback-panel",
      item: {
        kind: "view",
        presence: "fixed",
        view: {
          kind: "view",
          id: fallbackRecord.id,
        },
      },
      region: "secondary",
    });
  },
});
