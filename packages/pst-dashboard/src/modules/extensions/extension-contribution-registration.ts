import { accountEvents } from "@pstdio/sdk/extensions";
import { createElement } from "react";
import i18n from "@/i18n";
import { apiClientOptions, buildAbsoluteApiUrl, getApiClient } from "@/lib/api";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { dashboardChatDraftScope, dashboardChatDraftStorage } from "@/shared/app/chat-draft-storage";
import { dashboardCommandIds } from "@/shared/app/commands";
import { createDashboardChatHost } from "@/shared/chat/native-chat-host";
import { createDashboardParamFieldRenderer } from "@/shared/command-params/dashboard-param-field";
import { uploadExtensionCommandFile } from "@/shared/extensions/api";
import { collectExtensionCommandNotifications } from "@/shared/extensions/command-outcome";
import {
  getExtensionPresentationLocale,
  localizeExtensionValue,
  type ResolvedLocalizable,
  type ResolvedWorkbenchExtensionMetadata,
  resolveLocalizableString,
} from "@/shared/extensions/extension-localization";
import {
  publishExtensionCommandEvent,
  subscribeToExtensionEventFeed,
  subscribeToExtensionEventReset,
} from "@/shared/extensions/extension-webview-broadcast";
import { canonicalDashboardResource } from "@/shared/extensions/resource-identity";
import {
  buildDashboardExtensionMenuRegistrations,
  buildDashboardWorkbenchWhenExpression,
  dashboardMenuTargetsById,
} from "@/shared/extensions/workbench-extension-contributions";
import { registerFlaggedPanel } from "@/shared/settings/flagged-panel";
import { configuredRelatedOpenings } from "@/shared/workbench/resource-openers";
import { workspaceTreeSources } from "@/shared/workspaces/workspace-files-source";
import {
  fileRendererRefreshEnvelopeFromCommand,
  type RegisterWorkbenchExtensionContributionsInput,
  registerWorkbenchExtensionContributions,
  toWorkbenchWhenExpression,
} from "@/workbench/public/extensions";
import type { Disposable, WorkbenchModuleContext } from "@/workbench/public/index";
import { sessionsNavigationWhen } from "../sessions/sessions-widget-flag";
import { DeclaredExtensionSettings } from "./components/declared-extension-settings";
import { ExtensionConnectionSettings } from "./components/extension-connection-settings";
import { ExtensionViewWidget } from "./components/extension-view-widget";
import { HarnessSessionImport } from "./components/harness-session-import";
import { connectionSettingsId } from "./data/use-extension-connections";
import { createSharedTableViews } from "./extension-board-views";
import {
  type ExecuteDashboardExtensionCommand,
  openSessionCommandResult,
  prepareExtensionCommandArgs,
} from "./extension-command-handler";
import { documentImageFiles } from "./extension-document-image-files";
import {
  createDashboardKanbanAdapter,
  toDashboardExtensionResource,
  toDashboardRowResource,
} from "./extension-kanban-adapter";
import { registerExtensionResourceHierarchy } from "./extension-resource-hierarchy";
import { watchOpenExtensionResource } from "./extension-resource-sync";
import { registerExtensionSetupShortcuts } from "./extension-setup-shortcuts";
import { ExtensionTreeWorkspaceDiff } from "./extension-tree-workspace-diff";

// Shown once for the registered set, never for the trial sets that isolate a failing extension.
export const notifyUnresolvedExtensionMenus = (
  ctx: Pick<WorkbenchModuleContext, "notifications">,
  metadata: ResolvedWorkbenchExtensionMetadata,
) => {
  for (const unresolved of buildDashboardExtensionMenuRegistrations(metadata).unresolved) {
    ctx.notifications.show({
      level: "warning",
      title: "Extension action unavailable",
      message: `The menu target “${unresolved.targetId}” for “${unresolved.contribution.label}” is not available.`,
    });
  }
};

export const disposeExtensionContributions = (disposables: Disposable[]) => {
  for (let index = disposables.length - 1; index >= 0; index -= 1) disposables[index]?.dispose();
};

interface RegisterExtensionContributionsInput {
  owner?: ReturnType<typeof getRuntimeCollections>;
  terminalRendererOwners?: RegisterWorkbenchExtensionContributionsInput["terminalRendererOwners"];
  chatRendererOwners?: RegisterWorkbenchExtensionContributionsInput["chatRendererOwners"];
  ctx: WorkbenchModuleContext;
  executeCommand: ExecuteDashboardExtensionCommand;
  metadata: ResolvedWorkbenchExtensionMetadata;
  projectId: string;
}

export const withDashboardWebviewUrls = (
  metadata: ResolvedWorkbenchExtensionMetadata,
): ResolvedWorkbenchExtensionMetadata => ({
  ...metadata,
  views: metadata.views.map((view) => {
    if (view.body.kind !== "webview") return view;
    return {
      ...view,
      body: {
        ...view.body,
        webview: {
          ...view.body.webview,
          runtimeUrl: buildAbsoluteApiUrl(view.body.webview.runtimeUrl),
          moduleUrl: buildAbsoluteApiUrl(view.body.webview.moduleUrl),
          styles: view.body.webview.styles?.map((url) => buildAbsoluteApiUrl(url)),
        },
      },
    };
  }),
});

export const localizeDashboardExtensionCommandResponse = <T extends { extensionId: string }>(
  response: T,
  owner = getRuntimeCollections(),
  projectId?: string,
) => localizeExtensionValue(response, response.extensionId, owner, projectId) as ResolvedLocalizable<T>;

import { captureWorkbenchContext } from "./workbench-context-connection";

export const registerExtensionContributions = (input: RegisterExtensionContributionsInput) => {
  const owner = input.owner ?? getRuntimeCollections();
  const disposables: Disposable[] = [];
  try {
    const menuResult = buildDashboardExtensionMenuRegistrations(input.metadata, (value, extensionId, args) =>
      resolveLocalizableString(value, extensionId, args, owner, input.projectId),
    );
    const kanban = createDashboardKanbanAdapter(input);
    disposables.push({
      dispose: subscribeToExtensionEventReset((reset) => {
        if (reset.projectId !== undefined && reset.projectId !== input.projectId) return;
        for (const view of input.metadata.views)
          if (!reset.extensionId || reset.extensionId === view.extensionId) input.ctx.views.refreshView(view.id, reset);
      }),
    });
    disposables.push(
      registerWorkbenchExtensionContributions({
        queries: getDashboardScopedQueries(owner),
        treeSources: workspaceTreeSources(owner),
        presentationLocale: getExtensionPresentationLocale(),
        chatRendererOwners: input.chatRendererOwners,
        chatDraftStorageScope: dashboardChatDraftScope(),
        chatDraftStorage: dashboardChatDraftStorage(),
        terminalRendererOwners: input.terminalRendererOwners,
        createChatHost: createDashboardChatHost,
        captureChatContext: (core, composer) => captureWorkbenchContext(owner, input.projectId, core, composer),
        resolveChatResource: canonicalDashboardResource,
        createChatParamField: createDashboardParamFieldRenderer,
        streamChatCommand: (commandId, body, signal) =>
          getApiClient().extensions.streamCommand(input.projectId, commandId, body, { signal }),
        createKeybindingWhenExpression: buildDashboardWorkbenchWhenExpression,
        createMenuWhenExpression: (contribution) => buildDashboardWorkbenchWhenExpression(contribution.when),
        createNavigationWhenExpression: (when, item) =>
          [buildDashboardWorkbenchWhenExpression(toWorkbenchWhenExpression(when)), sessionsNavigationWhen(item)]
            .filter(Boolean)
            .join(" && ") || undefined,
        executeCommand: async (commandId, body, signal) => {
          const reportActionError = input.ctx.notifications.captureActionError("Extension command");
          const rawResponse = await input.executeCommand(input.projectId, commandId, body, signal);
          signal?.throwIfAborted();
          const response = localizeDashboardExtensionCommandResponse(rawResponse, owner, input.projectId);
          for (const notification of collectExtensionCommandNotifications(response)) {
            if (notification.level === "error") {
              reportActionError(new Error(notification.message ?? notification.title));
              continue;
            }
            input.ctx.notifications.show({
              level: notification.level,
              title: notification.title,
              message: notification.message,
              metadata: notification.metadata,
            });
          }
          publishExtensionCommandEvent(
            response,
            {
              ...fileRendererRefreshEnvelopeFromCommand(body, response),
              projectId: input.projectId,
            },
            owner,
          );
          if (!response.outcome.ok || !response.outcome.navigationRequests?.length) {
            await openSessionCommandResult(input.ctx, input.projectId, response);
          }
          return response;
        },
        kanbanAdapter: kanban,
        nativeDocuments: getApiClient().nativeDocuments,
        createDocumentImageFiles: documentImageFiles,
        async openWorkspaceMedia(id, path, signal) {
          const url = buildAbsoluteApiUrl(
            `/v1/workspaces/${encodeURIComponent(id)}/media?${new URLSearchParams({ path })}`,
          );
          const { token } = apiClientOptions();
          if (!token) return url;
          const response = await fetch(url, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            signal,
            redirect: "error",
          });
          // A loopback server without a grant issuer can reuse a previously authenticated origin.
          // Its direct GET still enforces the runtime's access checks. Never fall back on 401 or 403.
          if (response.status === 404) return url;
          if (!response.ok) throw new Error("Cannot open workspace video");
          const { grant } = await response.json();
          return buildAbsoluteApiUrl(`/v1/workspace-media?${new URLSearchParams({ grant })}`);
        },
        resourceChanges: getApiClient().resourceChanges,
        resourceActivity: {
          api: getApiClient().activity,
          typing: (resource, signal) => getApiClient().activity.typing(resource, signal),
          watch: (resource, options) => getApiClient().activity.watch(resource, options),
          targets: async () => {
            const api = getApiClient().agents;
            const targets: { harnessId: string; modelId: string; label: string }[] = [];
            let cursor: string | undefined;
            do {
              const page = await api.query(input.projectId, { cursor, limit: 100 });
              for (const harness of page.items) {
                let modelCursor: string | undefined;
                do {
                  const models = await api.queryModels(input.projectId, harness.id, {
                    cursor: modelCursor,
                    limit: 100,
                  });
                  targets.push(
                    ...models.items.map((model) => ({
                      harnessId: harness.id,
                      modelId: model.id,
                      label: `${harness.name} · ${model.label ?? model.id}`,
                    })),
                  );
                  modelCursor = models.nextCursor ?? undefined;
                } while (modelCursor);
              }
              cursor = page.nextCursor ?? undefined;
            } while (cursor);
            return targets;
          },
        },
        textEditing: getApiClient().textEditing,
        dataTableAdapter: {
          resolveRowResource: (_record, row) =>
            toDashboardRowResource(row.resource, input.projectId, input.metadata.resourceKinds),
          createViewsProvider: (record) => createSharedTableViews(input.projectId, record, input.metadata),
        },
        menuSlotsById: menuResult.menuSlotsById,
        menuTargetsById: dashboardMenuTargetsById,
        menuRegistrations: menuResult.registrations,
        metadata: withDashboardWebviewUrls(input.metadata),
        prepareCommandArgs: (commandId, args, _context, onArgsChange) =>
          prepareExtensionCommandArgs({
            args,
            commandId,
            onArgsChange,
            projectId: input.projectId,
            uploadFile: uploadExtensionCommandFile,
          }),
        projectId: input.projectId,
        resolveRelatedResourceOpenings: (resource, signal) => configuredRelatedOpenings(input.ctx, resource, signal),
        resolveTreeNodeResource: (resource) =>
          toDashboardExtensionResource(resource, input.projectId, input.metadata.resourceKinds)!,
        renderTreeNodeEndContent: (resource) =>
          resource.type === "workspace" && (!resource.projectId || resource.projectId === input.projectId)
            ? createElement(ExtensionTreeWorkspaceDiff, { owner, projectId: input.projectId, workspaceId: resource.id })
            : undefined,
        renderWebview: (renderInput) => createElement(ExtensionViewWidget, { input: renderInput }),
        registerSettingsPanel: (panel) => {
          if (panel.id === "pstdio.cloud.settings-panel.team")
            return registerFlaggedPanel(input.ctx, panel, ["teams_enabled"], owner);
          // Earlier Cloud releases contributed a separate policy panel.
          if (panel.id === "pstdio.cloud.settings-panel.managed-extensions")
            return registerFlaggedPanel(input.ctx, panel, ["teams_enabled", "managed_extensions_enabled"], owner);
          return input.ctx.settings.registerPanel(panel);
        },
        harnessSettings: (extensionId) => {
          if (!input.metadata.harnesses?.some((harness) => harness.extensionId === extensionId)) return;
          return {
            id: `${extensionId}.import-sessions`,
            title: i18n.t("harnessImport.title", { ns: "projects" }),
            render: () =>
              createElement(HarnessSessionImport, { projectId: input.projectId, extensionId, workbench: input.ctx }),
          };
        },
        connectionSettings: (extensionId) => {
          const definitions = input.metadata.connections?.filter((item) => item.extensionId === extensionId);
          if (!definitions?.length) return;
          return {
            id: connectionSettingsId(extensionId),
            title: i18n.t("projectSettings.extensionsPanel.connections.title", { ns: "projects" }),
            render: () => createElement(ExtensionConnectionSettings, { projectId: input.projectId, definitions }),
          };
        },
        renderDeclaredSettings: (extensionId, keys) =>
          createElement(DeclaredExtensionSettings, {
            projectId: input.projectId,
            extensionId,
            keys,
            openSetup: input.metadata.projectSetups?.some((setup) => setup.extensionId === extensionId)
              ? () => input.ctx.commands.executeCommand(dashboardCommandIds.openProjectSetup)
              : undefined,
          }),
        publishesCommandRefreshEvents: true,
        subscribeRefreshEvents: (listener) => {
          const unsubscribe = subscribeToExtensionEventFeed((event) => {
            if (event.projectId === input.projectId || event.id === accountEvents.changed.id) listener(event);
          }, owner);
          return { dispose: unsubscribe };
        },
        subscribeRefreshReset: (listener) => ({ dispose: subscribeToExtensionEventReset(listener, owner) }),
        workbench: input.ctx,
      }),
      registerExtensionResourceHierarchy(input.ctx, { metadata: input.metadata, projectId: input.projectId }),
      ...registerExtensionSetupShortcuts(input.ctx, input.metadata),
      watchOpenExtensionResource(input.ctx, input),
    );
  } catch (error) {
    disposeExtensionContributions(disposables);
    throw error;
  }
  return disposables;
};
