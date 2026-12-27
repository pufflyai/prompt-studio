import { contributionRefId } from "@pstdio/sdk/extensions";
import { prepareWorkbenchNavigation } from "./controllers/navigation/compound-navigation";
import { openPageDialog } from "./controllers/navigation/page-dialog";
import { canOpenCorePanel } from "./controllers/navigation/panel-target";
import { resolveResourceTabTarget } from "./controllers/navigation/resource-page-tab";
import { activeMainTrayScope } from "./controllers/page-runtime/page-main-scope";
import { currentViewerSource } from "./controllers/resource-viewers/viewer-source";
import type { CommandParamSchema } from "./registries/commands/command-registry";
import type { WorkbenchRegion } from "./registries/layout/layout-model";
import {
  createNavigationRegistry,
  type NavigationInvocationContext,
} from "./registries/navigation/navigation-registry";
import { authorizeResourceReopen } from "./registries/resources/resource-reopen";
import type { WorkbenchCore } from "./workbench-core-types";

export const revealPanelRegion = (core: WorkbenchCore, region: WorkbenchRegion) => {
  if (region === "secondary" && !core.shell.getPanelPolicy("secondary").open) {
    core.shell.setRegionOpen("secondary", true);
  }
  if (region === "side") core.sidePanel.open();
};

/** The caller left out a value that only the person can give, so the command opens its form first. */
const lacksRequiredParams = (params: CommandParamSchema | undefined, args: unknown) => {
  const given = typeof args === "object" && args !== null ? (args as Record<string, unknown>) : {};
  return Object.entries(params ?? {}).some(
    ([key, param]) =>
      param.required &&
      param.resolvedFrom !== "resource" &&
      param.defaultValue === undefined &&
      given[key] === undefined,
  );
};

const sidePreviewSource = (core: WorkbenchCore, context?: NavigationInvocationContext) => {
  const identity = context?.viewer;
  const source = identity && currentViewerSource(core, identity);
  return source?.region === "side" && source.widget.tabRetention === "preview" ? source : undefined;
};

export const createCoreNavigationRegistry = (
  resolveCore: () => WorkbenchCore,
  openHref: (href: string, context?: NavigationInvocationContext) => unknown = (href) =>
    globalThis.open(href, "_blank", "noopener,noreferrer"),
) =>
  createNavigationRegistry({
    getProjectId: () => resolveCore().pages.store.getState().projectId,
    resolveDispatcher: () => {
      const core = resolveCore();
      return {
        prepareNavigation: (targets, context) =>
          prepareWorkbenchNavigation(core, targets, {
            insertInMainTabs: Boolean(context?.trayAction),
            mainTabScope: context?.trayAction ? activeMainTrayScope(core.pages.store.getState()) : undefined,
            targetMainTray: Boolean(context?.trayAction) && context?.trayRegion === "main",
            previewSource: sidePreviewSource(core, context),
            onCommit: context?.onNavigationCommit,
          }),
        canOpenPanel: (target) => canOpenCorePanel(core, target),
        canExecuteCommand: (commandId) => Boolean(core.commands.getCommand(commandId)),
        openPanelTarget: (target, context) =>
          prepareWorkbenchNavigation(core, [target], {
            previewSource: sidePreviewSource(core, context),
            onCommit: context?.onNavigationCommit,
          }).commit(),
        openViewerTarget: (target, context) => {
          if (!context?.viewer) throw new Error("Viewer navigation requires a calling viewer");
          return core.viewers.change(context.viewer, target, context);
        },
        openDialogTarget: (target) => openPageDialog(core, target),
        openStatusTarget: (target) => core.statusBar.openItem(contributionRefId(target.item)),
        openPageTarget: (target, context) => {
          const resolved = resolveResourceTabTarget(core, target, core.pages.store.getState(), {
            insertInMainTabs: Boolean(context?.trayAction),
          });
          if (resolved.target.kind === "panel" || context?.onNavigationCommit)
            return prepareWorkbenchNavigation(core, [resolved.target], {
              location: resolved.location,
              previewSource: sidePreviewSource(core, context),
              onCommit: context?.onNavigationCommit,
            }).commit();
          const resource =
            resolved.target.resource && authorizeResourceReopen(core.resources, resolved.target.resource);
          const result = core.pageLocations.navigate(resource ? { ...resolved.target, resource } : resolved.target);
          if (!result.ok) throw new Error(result.diagnostic.message);
          return result;
        },
        executeCommand: (commandId, args, region, context) => {
          const commandContext = {
            ...(region ? { region } : {}),
            ...(context?.trayAction === "panel-add" ? { source: context.trayAction } : {}),
            ...(context?.viewer ? { placement: context.viewer } : {}),
            ...(context?.projectId ? { projectId: context.projectId } : {}),
            removalVersion: context?.removalVersion,
            isViewerCurrent: context?.isViewerCurrent,
            mainAdd: context?.mainAdd,
          };
          const record = core.commands.getCommand(commandId);
          if (!record || !lacksRequiredParams(record.command.params, args))
            return core.commands.executeCommand(commandId, args, commandContext);
          const { label } = record.command;
          core.commandPalette.requestParams({ record, label, submitLabel: label, args, context: commandContext });
        },
        openHref,
      };
    },
  });
