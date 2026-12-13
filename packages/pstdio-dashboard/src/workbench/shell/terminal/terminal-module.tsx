import { workbenchText } from "@/workbench/model/shared/localization";
import {
  type ResourceRef,
  type WorkbenchCoreContributionContext,
  type WorkbenchLayout,
  type WorkbenchModuleContribution,
  type WorkbenchPanelRegion,
  workbenchPanelRegions,
} from "../../model";
import { toPanelInstance } from "../../model/registries/layout/panel-api";
import { watchClosedTerminalPlacements } from "./watch-terminal-placements";
import { WorkbenchTerminalPanel } from "./workbench-terminal-panel";
// The host-owned terminal panel in the workbench `secondary` (bottom) region.
// Exported so hosts can open or assert it directly.
export const WORKBENCH_TERMINAL_WIDGET_ID = "workbench.terminal";
// Built-in command to open (or focus) the terminal panel. Registered by the
// surface module so it is available in the command palette without host wiring.
export const WORKBENCH_TERMINAL_OPEN_COMMAND_ID = "workbench.terminal.open";
/** Suggested secondary-region size for hosts that mount the terminal (createWorkbench regionSettings). */
export const WORKBENCH_TERMINAL_PANEL_SIZE = { defaultPx: 240, minPx: 128 };
interface OpenWorkbenchTerminalOptions {
  resource?: ResourceRef;
  reveal?: boolean;
  region?: WorkbenchPanelRegion;
}
type TerminalResource = OpenWorkbenchTerminalOptions["resource"];
const terminalPlacements = (layout: WorkbenchLayout) =>
  workbenchPanelRegions
    .flatMap((region) => layout.regions[region].widgets)
    .filter((placement) => placement.viewId === WORKBENCH_TERMINAL_WIDGET_ID);
const terminalTitlePattern = /^Terminal (\d+)$/;
const terminalIdPattern = /^(\d+)-/;
const nextTerminalIndexes = new WeakMap<WorkbenchCoreContributionContext["layout"]["store"], number>();
const getInitialTerminalIndex = (ctx: WorkbenchCoreContributionContext) => {
  const placements = terminalPlacements(ctx.layout.getLayout());
  const titleIndexes = placements
    .map(
      (placement) =>
        terminalIdPattern.exec(placement.resource?.id ?? "")?.[1] ??
        terminalTitlePattern.exec(placement.title ?? "")?.[1],
    )
    .filter((index): index is string => index !== undefined)
    .map((index) => Number.parseInt(index, 10));
  return Math.max(placements.length, ...titleIndexes) + 1;
};
const getNextTerminalIndex = (ctx: WorkbenchCoreContributionContext) => {
  const nextIndex = Math.max(nextTerminalIndexes.get(ctx.layout.store) ?? 1, getInitialTerminalIndex(ctx));
  nextTerminalIndexes.set(ctx.layout.store, nextIndex + 1);
  return nextIndex;
};
const hasWorkspacePath = (resource: TerminalResource) =>
  typeof resource?.metadata?.workspacePath === "string" && resource.metadata.workspacePath.length > 0;
const getTerminalResource = (ctx: WorkbenchCoreContributionContext, resource: TerminalResource) => {
  const activeResource = ctx.getActiveResource();
  const primaryResource = ctx.getPrimaryResource();
  return (
    (hasWorkspacePath(resource) ? resource : undefined) ??
    (hasWorkspacePath(activeResource) ? activeResource : undefined) ??
    (hasWorkspacePath(primaryResource) ? primaryResource : undefined) ??
    resource ??
    primaryResource
  );
};
/** @deprecated Install a native terminal extension and execute its public open command. */
export const openWorkbenchTerminal = (
  ctx: WorkbenchCoreContributionContext,
  input: OpenWorkbenchTerminalOptions = {},
) => {
  const { reveal = true, region = "secondary" } = input;
  const workspace = getTerminalResource(ctx, input.resource);
  const index = getNextTerminalIndex(ctx);
  const title = workbenchText("terminalNumber", { number: index });
  const id = `${String(index).padStart(8, "0")}-${globalThis.crypto.randomUUID()}`;
  const resource: ResourceRef = {
    type: "terminal",
    id,
    extensionId: "pstdio",
    projectId: workspace?.projectId ?? ctx.pages.store.getState().projectId,
    label: title,
    icon: "SquareTerminal",
    metadata: workspace?.metadata,
  };
  const identity = ctx.shellPlacements.openPlacement({
    placementId: WORKBENCH_TERMINAL_WIDGET_ID,
    resource,
    open: "pin",
    title,
    region,
  });
  if (identity.kind !== "shell") throw new Error("Terminal placement must be shell-owned");
  if (reveal && region !== "main") {
    ctx.shell.setRegionOpen(region, true);
  }
  const placement = ctx.layout
    .getLayout()
    .regions[region].widgets.find(
      (candidate) =>
        candidate.placementIdentity?.kind === "shell" &&
        candidate.placementIdentity.placementId === identity.placementId &&
        candidate.placementIdentity.instanceKey === identity.instanceKey,
    );
  if (!placement) throw new Error(`Terminal placement did not open: ${identity.instanceKey}`);
  return toPanelInstance(placement);
};
/**
 * @deprecated Hosts should install a native terminal extension; retain this only for existing embedders.
 * Host-owned terminal surface: tabbed placements in the `secondary` region whose
 * chrome, focus, lifecycle, and styling belong to the workbench. Sessions are
 * owned by `workbench.terminal` (the same registry the `terminal.session`
 * webview capability uses); the host injects a session opener via
 * `workbench.terminal.setSessionOpener(...)`. Closing a tab kills its session;
 * disposing the controller kills every live session.
 */
export const createWorkbenchTerminalModule = (): WorkbenchModuleContribution => ({
  id: "workbench.terminal.surface",
  activate(ctx) {
    const disposables = [
      ctx.views.registerView({
        id: WORKBENCH_TERMINAL_WIDGET_ID,
        title: workbenchText("terminal"),
        icon: "SquareTerminal",
        body: {
          kind: "react",
          render: (input) => <WorkbenchTerminalPanel placement={input.instance} workbench={input.workbench} />,
        },
      }),
      ctx.shellPlacements.registerPlacement({
        id: WORKBENCH_TERMINAL_WIDGET_ID,
        item: {
          kind: "binding",
          binding: {
            kinds: [
              {
                kind: "resource-kind",
                id: "terminal",
              },
            ],
            view: {
              kind: "view",
              id: WORKBENCH_TERMINAL_WIDGET_ID,
            },
            cardinality: "many",
            add: { kind: "command", target: { command: { kind: "command", id: WORKBENCH_TERMINAL_OPEN_COMMAND_ID } } },
          },
        },
        region: "secondary",
        mountStrategy: "keep-mounted",
        // Background flows mint terminals without user intent; a closed Secondary
        // Panel must stay closed until an explicit open reveals it.
        hiddenByDefault: true,
      }),
      watchClosedTerminalPlacements(ctx, WORKBENCH_TERMINAL_WIDGET_ID),
      ctx.commands.registerCommand(
        {
          id: WORKBENCH_TERMINAL_OPEN_COMMAND_ID,
          get label() {
            return workbenchText("openTerminal");
          },
          category: "Terminal",
          icon: "SquareTerminal",
        },
        {
          execute: (_args, context) =>
            openWorkbenchTerminal(ctx, { resource: context?.resource, region: context?.region }),
        },
      ),
    ];
    return disposables;
  },
});
