import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import type { ExtensionDefinition, RendererCallback, ViewBody } from "@pstdio/sdk/extensions";
import { normalizeKanbanViewDefaults, normalizeResourceListViewDefaults } from "pstdio-api-contracts";
import { emptyWorkbenchExtensionMetadata } from "../../extension-host/contributions/extension-contributions";
import { registerWorkbenchExtensionContributions } from "../../extension-host/host/workbench-extension-host";
import { createWorkbench } from "../../model";
import { previewNavigationTarget, previewPage } from "./extension-preview-composition";
import { registerPreviewNavigation } from "./extension-preview-navigation";

const extensionId = "preview.guide";
const contributionId = (kind: string, id: string) => `${extensionId}.${kind}.${id}`;
const normalizedRef = <Kind extends string>(ref: { extensionId?: string; kind: Kind; id: string }) => ({
  extensionId: ref.extensionId ?? extensionId,
  kind: ref.kind,
  id: ref.id,
});

const createPreviewMetadata = (definition: ExtensionDefinition) => {
  const handlers = new Map<string, RendererCallback>();
  const handler = (rendererId: string, kind: string, operation: string, callback: unknown) => {
    if (typeof callback !== "function") return undefined;
    const id = `${rendererId}.${kind}.${operation}`;
    handlers.set(id, callback as RendererCallback);
    return id;
  };

  const views = (definition.views ?? []).map((view) => {
    const body = view.body as ViewBody & Record<string, unknown>;
    const id = contributionId("view", view.id);
    let metadataBody: WorkbenchExtensionMetadata["views"][number]["body"];

    if (body.kind === "tree") {
      metadataBody = {
        kind: "tree",
        bodyHandlerId: handler(id, "tree", "body", body.body)!,
        headerHandlerId: handler(id, "tree", "header", body.header),
        childrenHandlerId: handler(id, "tree", "children", body.children),
        footerHandlerId: handler(id, "tree", "footer", body.footer),
        defaultExpandedSectionIds: body.defaultExpandedSectionIds,
        defaultExpandedNodeIds: body.defaultExpandedNodeIds,
        searchable: body.searchable,
        searchPlaceholder: body.searchPlaceholder,
      };
    } else if (body.kind === "dataTable") {
      metadataBody = {
        kind: "dataTable",
        columns: body.columns,
        queryHandlerId: handler(id, "dataTable", "query", body.query)!,
        rowActivationHandlerId: handler(id, "dataTable", "onRowActivate", body.onRowActivate),
        selectionMode: body.selectionMode,
        initialPageSize: body.initialPageSize,
        pageSizeOptions: body.pageSizeOptions,
      };
    } else if (body.kind === "kanban" || body.kind === "resourceList") {
      metadataBody = {
        kind: body.kind,
        attributes: body.attributes?.map((attribute) => ({
          ...attribute,
          type:
            attribute.type.kind === "enum" || attribute.type.kind === "enum-multi"
              ? {
                  ...attribute.type,
                  options: attribute.type.options.map((option) => ({
                    ...option,
                    noteAction: option.noteAction ? previewNavigationTarget(option.noteAction) : undefined,
                    contextMenuActions: option.contextMenuActions?.map((item) => ({
                      ...item,
                      action: previewNavigationTarget(item.action),
                    })),
                  })),
                }
              : attribute.type,
        })),
        queryHandlerId: handler(id, body.kind, "query", body.query)!,
        attributeChangeHandlerId: handler(id, body.kind, "onAttributeChange", body.onAttributeChange),
        moveHandlerId: handler(id, body.kind, "onMove", "onMove" in body ? body.onMove : undefined),
        ...(body.kind === "resourceList" ? normalizeResourceListViewDefaults(body) : normalizeKanbanViewDefaults(body)),
        defaultActiveViewId: body.defaultActiveViewId,
        hideToolbar: body.hideToolbar,
      };
    } else if (body.kind === "file") {
      metadataBody = {
        kind: "file",
        saveMode: body.saveMode,
        document: body.document,
        loadHandlerId: handler(id, "file", "load", body.load)!,
        saveHandlerId: handler(id, "file", "save", body.save),
      };
    } else if (body.kind === "controls") {
      metadataBody = {
        kind: "controls",
        queryHandlerId: handler(id, "controls", "query", body.query)!,
        valueChangeHandlerId: handler(id, "controls", "onValueChange", body.onValueChange),
        applyHandlerId: handler(id, "controls", "onApply", body.onApply),
        resetHandlerId: handler(id, "controls", "onReset", body.onReset),
        defaultValues: body.defaultValues,
        emptyTitle: body.emptyTitle,
        emptyDescription: body.emptyDescription,
      };
    } else {
      throw new Error(`The extension onboarding preview does not support ${body.kind} views`);
    }

    return {
      id,
      localId: view.id,
      extensionId,
      title: view.title,
      icon: view.icon,
      body: metadataBody,
    };
  });

  const pages = (definition.pages ?? []).map((page) =>
    previewPage(page, (id, tab) => (tab ? { queryHandlerId: handler(id, "tab", "query", tab.query)! } : undefined)),
  );

  const navigationItems = (definition.navigationItems ?? []).map((item) => ({
    id: contributionId("navigation-item", item.id),
    extensionId,
    owner: normalizedRef(item.owner),
    slot: item.slot ?? "content",
    label: item.label,
    icon: item.icon,
    group: item.group,
    action: previewNavigationTarget(item.action),
  }));

  const navigationTrees = (definition.navigationTrees ?? []).map((tree) => ({
    id: contributionId("navigation-tree", tree.id),
    extensionId,
    owner: normalizedRef(tree.owner),
    slot: tree.slot ?? "content",
    view: normalizedRef(tree.view),
    ...(tree.resourceScope ? { resourceScope: tree.resourceScope } : {}),
  }));

  const resourceKinds = (definition.resourceKinds ?? []).map((kind) => ({
    id: contributionId("resource-kind", kind.id),
    localId: kind.id,
    extensionId,
    label: kind.label,
    icon: kind.icon,
    menuSlots: [],
  }));

  const metadata = {
    ...emptyWorkbenchExtensionMetadata,
    extensions: [
      {
        id: extensionId,
        name: "guide",
        displayName: "Guide",
        version: "1.0.0",
        sourcePath: "/preview/guide/extension.ts",
      },
    ],
    views,
    pages,
    navigationItems,
    navigationTrees,
    resourceKinds,
  } as WorkbenchExtensionMetadata;

  return { handlers, metadata };
};

export const createExtensionPreview = (definition: ExtensionDefinition, pageId: string) => {
  const { handlers, metadata } = createPreviewMetadata(definition);
  const page = { extensionId, kind: "page" as const, id: pageId };
  const workbench = createWorkbench({ defaultPage: page });

  workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
  workbench.registerModule({
    id: "preview.extension-preview",
    activate(ctx) {
      return registerWorkbenchExtensionContributions({
        metadata,
        projectId: "preview",
        workbench: ctx,
        executeCommand: async (commandId, request) => {
          const callback = handlers.get(commandId);
          if (!callback) throw new Error(`Story handler not found: ${commandId}`);
          return callback({} as never, (request.params ?? {}) as never);
        },
      });
    },
  });

  workbench.pageLocations.setProject("preview");
  workbench.pageLocations.navigate({ kind: "page", page });
  if (definition.navigationItems?.length || definition.navigationTrees?.length) registerPreviewNavigation(workbench);
  return workbench;
};
