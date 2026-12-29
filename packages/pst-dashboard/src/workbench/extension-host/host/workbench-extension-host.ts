import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { matchesResourceWhen } from "@pstdio/sdk/extensions";
import { declaredCreateCommandIds, text } from "pst-extensions/workbench";
import type { Disposable, WorkbenchCommandExecutionContext } from "../../model";
import { workbenchCommandPaletteMenuPath } from "../../model";
import { getWorkbenchOperations } from "../../model/registries/mutations/operations";
import { installResourceChanges } from "../../shell/resource-changes/change-store";
import { registerWorkbenchExtensionActionBars } from "../contributions/action-bar-contributions";
import { registerWorkbenchExtensionChatRenderers } from "../contributions/chat-renderer-contributions";
import { registerWorkbenchExtensionCommandPaletteResources } from "../contributions/command-palette-resource-contributions";
import { registerWorkbenchExtensionControlsRenderers } from "../contributions/controls-renderer-contributions";
import { registerWorkbenchExtensionDataTableRenderers } from "../contributions/data-table-renderer-contributions";
import {
  buildWorkbenchExtensionCommandPaletteRegistrations,
  buildWorkbenchExtensionMenuRegistrations,
} from "../contributions/extension-contributions";
import { registerWorkbenchExtensionFileRenderers } from "../contributions/file-renderer-contributions";
import { registerWorkbenchExtensionKanbanRenderers } from "../contributions/kanban-renderer-contributions";
import { registerWorkbenchExtensionNavigationItems } from "../contributions/navigation-item-contributions";
import { localizeParamSchema } from "../contributions/param-schema-localization";
import { registerWorkbenchExtensionTabs } from "../contributions/tabs-contributions";
import { registerWorkbenchExtensionTerminalRenderers } from "../contributions/terminal-renderer-contributions";
import { registerWorkbenchExtensionTreeRenderers } from "../contributions/tree-renderer-contributions";
import { registerResourceKinds } from "./resource-kind-contributions";
import { registerResourcePageMenus } from "./resource-page-menus";
import {
  createExtensionSlot,
  executeWorkbenchExtensionCommand,
  type WorkbenchExtensionCommandContext,
} from "./workbench-extension-command";
import type {
  InternalRegisterWorkbenchExtensionContributionsInput,
  RegisterWorkbenchExtensionContributionsInput,
} from "./workbench-extension-host-types";
import { registerWorkbenchExtensionKeybindings } from "./workbench-extension-keybindings";

export type { RegisterWorkbenchExtensionContributionsInput } from "./workbench-extension-host-types";

import { toInternalWorkbenchExtensionMetadata } from "./workbench-extension-metadata-adapter";
import { registerWorkbenchExtensionRendererRefreshEvents } from "./workbench-extension-refresh";
import { registerSettings, registerViewMenus, registerWebviewPanels } from "./workbench-extension-surfaces";
import { createWorkbenchExtensionTabPresentation } from "./workbench-extension-tab-presentation";
import { registerWorkbenchIdentityAliases } from "./workbench-identity-aliases";

const disposeAll = (disposables: Disposable[]) => {
  for (let index = disposables.length - 1; index >= 0; index -= 1) disposables[index]?.dispose();
};
const asParams = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
const prepareCommandArgs = (
  context: WorkbenchExtensionCommandContext,
  commandId: string,
  args: unknown,
  executionContext?: WorkbenchCommandExecutionContext,
  onArgsChange?: (args: unknown) => void,
) => context.prepareCommandArgs?.(commandId, args, executionContext, onArgsChange) ?? args;
const registerCommands = (
  context: WorkbenchExtensionCommandContext,
  metadata: Pick<WorkbenchExtensionMetadata, "commands">,
) =>
  context.workbench.commands.registerCommands(
    metadata.commands.map((command) => ({
      command: {
        id: command.id,
        label: text(command.title, command.id),
        description: text(command.description),
        params: localizeParamSchema(command.params, text, command.extensionId, command.confirmation?.confirmedParam),
        resourceMutation: command.resourceMutation,
        copyResultToClipboard: command.copyResultToClipboard,
      },
      handler: {
        prepareArgs: (args, executionContext, onArgsChange) =>
          prepareCommandArgs(context, command.id, args, executionContext, onArgsChange),
        execute: (args, executionContext) =>
          executeWorkbenchExtensionCommand(context, command.id, {
            ...executionContext,
            params: asParams(args),
            foreground: true,
            resource: executionContext?.resource,
            signal: executionContext?.signal,
            region: executionContext?.region,
            placement: executionContext?.placement,
          }),
      },
      metadata: { ownerId: command.extensionId, source: "extension" },
    })),
  );
const menuCommandResource = (
  input: InternalRegisterWorkbenchExtensionContributionsInput,
  executionContext: WorkbenchCommandExecutionContext | undefined,
) => executionContext?.resource ?? input.workbench.getPrimaryResource();
const registerMenus = (
  input: InternalRegisterWorkbenchExtensionContributionsInput,
  context: WorkbenchExtensionCommandContext,
) => {
  if (!input.menuSlotsById) return [] as Disposable[];
  const { registrations } = buildWorkbenchExtensionMenuRegistrations({
    metadata: input.metadata,
    menuSlotsById: input.menuSlotsById,
    menuTargetsById: input.menuTargetsById,
    createWhenExpression: input.createMenuWhenExpression,
  });
  const defaultRegistrations = registrations.map(({ menuItem, menuPath, ...registration }) => ({
    ...registration,
    menuItems: [{ menuItem, menuPath }],
  }));
  const resolvedRegistrations = input.menuRegistrations ?? defaultRegistrations;
  const commands = input.workbench.commands.registerCommands(
    resolvedRegistrations.map((registration) => ({
      command: registration.command,
      handler: {
        prepareArgs: (args, executionContext, onArgsChange) =>
          prepareCommandArgs(context, registration.targetCommandId, args, executionContext, onArgsChange),
        execute: (args, executionContext) =>
          executeWorkbenchExtensionCommand(context, registration.targetCommandId, {
            ...executionContext,
            params: { ...(registration.contribution.params ?? {}), ...(asParams(args) ?? {}) },
            resource: menuCommandResource(input, executionContext),
            slot: createExtensionSlot({
              id: registration.contribution.slotId,
              kind: "menu",
              projectId: input.projectId,
              context: {
                ...(executionContext?.slot?.id === registration.contribution.slotId
                  ? executionContext.slot.context
                  : {}),
                projectId: input.projectId,
                panelId: registration.contribution.id,
              },
            }),
          }),
      },
    })),
  );
  return [
    commands,
    ...resolvedRegistrations.flatMap((registration) =>
      registration.menuItems.map(({ menuPath, menuItem }) =>
        input.workbench.layout.registerMenuItem(menuPath, menuItem),
      ),
    ),
  ];
};
const registerCommandPaletteContributions = (
  input: InternalRegisterWorkbenchExtensionContributionsInput,
  context: WorkbenchExtensionCommandContext,
) => {
  const registrations = buildWorkbenchExtensionCommandPaletteRegistrations({ metadata: input.metadata });
  const commands = input.workbench.commands.registerCommands(
    registrations.map((registration) => ({
      command: registration.command,
      handler: {
        prepareArgs: (args, executionContext, onArgsChange) =>
          prepareCommandArgs(context, registration.targetCommandId, args, executionContext, onArgsChange),
        execute: (args, executionContext) =>
          executeWorkbenchExtensionCommand(context, registration.targetCommandId, {
            ...executionContext,
            params: { ...(registration.contribution.params ?? {}), ...(asParams(args) ?? {}) },
            resource: menuCommandResource(input, executionContext),
            slot: createExtensionSlot({
              id: "workbench.commandPalette",
              kind: "menu",
              projectId: input.projectId,
              context: { panelId: registration.contribution.id },
            }),
          }),
        isVisible: () =>
          matchesResourceWhen(registration.contribution.when, input.workbench.getPrimaryResource()?.type),
      },
    })),
  );
  return [
    commands,
    ...registrations.map((registration) =>
      input.workbench.layout.registerMenuItem(workbenchCommandPaletteMenuPath, registration.menuItem),
    ),
  ];
};
const matchesActiveMode = (
  input: InternalRegisterWorkbenchExtensionContributionsInput,
  when:
    | {
        mode?: string | string[];
      }
    | undefined,
) => {
  const modes = when?.mode;
  if (!modes) return true;
  const active = input.workbench.modes.getActiveModeId() ?? "";
  return Array.isArray(modes) ? modes.includes(active) : modes === active;
};
const registerStatusBarItems = (input: InternalRegisterWorkbenchExtensionContributionsInput) =>
  (input.metadata.statusBarItems ?? []).map((item) =>
    input.workbench.statusBar.registerItem({
      id: item.id,
      viewId: item.viewId,
      popoverViewId: item.popoverViewId,
      label: item.label,
      icon: item.icon,
      activity: item.activity,
      slot: item.slot,
      order: item.order,
      isVisible: () =>
        matchesActiveMode(
          input,
          item.when as
            | {
                mode?: string | string[];
              }
            | undefined,
        ),
    }),
  );
const registerPages = (input: InternalRegisterWorkbenchExtensionContributionsInput) =>
  input.metadata.pages.map((page) => input.workbench.pages.registerPage(page));
const registerModes = (input: InternalRegisterWorkbenchExtensionContributionsInput) =>
  input.metadata.modes.map((mode) =>
    input.workbench.modes.registerMode({
      id: mode.modeId,
      label: text(mode.label, mode.modeId),
      panels: mode.panelRegions,
      regionSettings: mode.regionSettings,
      floatingPanels: mode.floatingPanels,
      canFullscreen: mode.canFullscreen,
      singleHeader: mode.singleHeader,
      defaultTheme: mode.defaultTheme,
      chrome: mode.chrome,
      activate: () => undefined,
    }),
  );
const registerModePlacements = (input: InternalRegisterWorkbenchExtensionContributionsInput) =>
  input.metadata.placements.map((placement) => input.workbench.modePlacements.registerPlacement(placement));

export const registerWorkbenchExtensionContributions = (sourceInput: RegisterWorkbenchExtensionContributionsInput) => {
  const disposables: Disposable[] = registerWorkbenchIdentityAliases(sourceInput);
  const input: InternalRegisterWorkbenchExtensionContributionsInput = {
    ...sourceInput,
    metadata: toInternalWorkbenchExtensionMetadata(sourceInput.metadata, {
      projectId: sourceInput.projectId,
      createTab: (metadata) => {
        const tab = createWorkbenchExtensionTabPresentation(sourceInput, metadata);
        disposables.push(tab);
        return tab;
      },
    }),
  };
  let terminals: ReturnType<typeof registerWorkbenchExtensionTerminalRenderers> | undefined;
  const context: WorkbenchExtensionCommandContext = {
    ...input,
    operations: input.queries ? getWorkbenchOperations(input.queries) : undefined,
    createCommandIds: declaredCreateCommandIds(sourceInput.metadata),
  };
  try {
    disposables.push(installResourceChanges(sourceInput));
    disposables.push(registerWorkbenchExtensionChatRenderers(sourceInput));
    disposables.push(registerWorkbenchExtensionActionBars(sourceInput));
    disposables.push(registerWorkbenchExtensionTabs(sourceInput));
    terminals = registerWorkbenchExtensionTerminalRenderers(sourceInput);
    disposables.push(terminals);
    disposables.push(registerCommands(context, input.metadata));
    disposables.push(
      ...registerWorkbenchExtensionKeybindings({
        bindings: input.metadata.keybindings,
        extensions: input.metadata.extensions,
        createWhenExpression: input.createKeybindingWhenExpression,
        workbench: input.workbench,
      }),
    );
    disposables.push(...registerMenus(input, context));
    disposables.push(...registerCommandPaletteContributions(input, context));
    disposables.push(
      registerWorkbenchExtensionTreeRenderers({
        ...input,
        publishesCommandRefreshEvents: Boolean(
          input.publishesCommandRefreshEvents && sourceInput.subscribeRefreshEvents,
        ),
        resolveNodeResource: input.resolveTreeNodeResource,
        renderNodeEndContent: input.renderTreeNodeEndContent,
      }),
    );
    disposables.push(registerWorkbenchExtensionFileRenderers(input));
    disposables.push(registerWorkbenchExtensionControlsRenderers(context, input.metadata.controlsRenderers ?? []));
    disposables.push(...registerWebviewPanels(input, sourceInput.metadata));
    disposables.push(...registerSettings(input));
    // Status-backed renderers query their provider while they register. Providers
    // must exist first so the renderer's live option source can load immediately.
    disposables.push(
      registerWorkbenchExtensionKanbanRenderers(context, input.metadata.kanbanRenderers ?? [], input.kanbanAdapter),
    );
    disposables.push(
      registerWorkbenchExtensionDataTableRenderers(
        context,
        input.metadata.dataTableRenderers ?? [],
        input.dataTableAdapter,
      ),
    );
    for (const view of sourceInput.metadata.views) {
      if (!view.live) continue;
      const owner = input.workbench.views.getView(view.id)?.content;
      if (!owner || owner.extensionId !== view.extensionId) continue;
      const source = createWorkbenchExtensionTabPresentation(sourceInput, {
        ...view.live,
        liveContent: true,
        extensionId: view.extensionId,
        placementId: view.id,
      });
      owner.live = source;
      disposables.push(source);
    }
    disposables.push(...registerViewMenus(input));
    disposables.push(
      registerWorkbenchExtensionCommandPaletteResources(context, input.metadata.commandPaletteResources ?? []),
    );
    disposables.push(
      ...registerWorkbenchExtensionNavigationItems({
        createWhenExpression: sourceInput.createNavigationWhenExpression,
        metadata: sourceInput.metadata,
        workbench: sourceInput.workbench,
      }),
    );
    if (sourceInput.subscribeRefreshEvents) {
      disposables.push(
        registerWorkbenchExtensionRendererRefreshEvents({
          metadata: sourceInput.metadata,
          subscribe: sourceInput.subscribeRefreshEvents,
          workbench: sourceInput.workbench,
        }),
      );
    }
    disposables.push(...registerStatusBarItems(input));
    disposables.push(...registerResourceKinds(input));
    if (input.metadata.resourceActions?.length)
      disposables.push(input.workbench.resources.registerActions(input.metadata.resourceActions));
    disposables.push(...registerModes(input));
    disposables.push(...registerResourcePageMenus(input));
    disposables.push(...registerModePlacements(input));
    disposables.push(...registerPages(input));
    terminals.commit();
    return {
      dispose() {
        disposeAll(disposables);
      },
    };
  } catch (error) {
    disposeAll(disposables);
    terminals?.rollback();
    throw error;
  }
};
