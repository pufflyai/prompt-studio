import { resolve } from "node:path";
import { type NavigationTarget, sessionBrowserId } from "@pstdio/sdk/extensions";
import {
  type LegacyExtensionContextBase as ExtensionContextBase,
  legacyExtensionApi,
} from "pstdio-api-contracts/extension-host";
import { loadExtensionSources, markHostContext, normalizeExtensionSources } from "pstdio-extensions";
import { createWorkbenchExtensionMetadata } from "pstdio-extensions/workbench";
import { createMemoryStorage, makeLegacyCommandContext as makeCommandContext } from "pstdio-legacy-import/testing";
import { buildDashboardWorkbenchWhenExpression } from "@/shared/extensions/workbench-extension-contributions";
import { registerWorkbenchExtensionContributions } from "@/workbench/public/extensions";
import type { WorkbenchCore } from "@/workbench/public/index";

// Load the production declarations, rather than maintaining a second Sessions UI in tests.
const loaded = await loadExtensionSources({
  extensionApiMode: legacyExtensionApi,
  extensionPackages: [
    { path: resolve(import.meta.dir, "../../../../../extensions/pstdio-session-browser"), sourceKind: "local_path" },
    { path: resolve(import.meta.dir, "../../../../../extensions/pstdio-workspaces"), sourceKind: "local_path" },
  ],
});
const runtime = normalizeExtensionSources(loaded.sources, loaded.diagnostics);
if (runtime.diagnostics.length) throw new Error(JSON.stringify(runtime.diagnostics));
// Resolve external owners against their real declarations, but let each test's
// Workspaces helper own its registrations instead of registering that provider twice.
const allMetadata = createWorkbenchExtensionMetadata({
  runtime,
  resolveWebview: ({ webview }) => ({
    ...webview,
    runtimeUrl: "/test-assets/runtime.js",
    moduleUrl: "/test-assets/session-view.js",
  }),
});
export const sessionProviderMetadata = Object.fromEntries(
  Object.entries(allMetadata).map(([key, records]) => [
    key,
    Array.isArray(records)
      ? records.filter((record: { extensionId?: string; id?: string; view?: { extensionId?: string } }) => {
          if (key === "navigationTrees" && record.extensionId === "pstdio.workspaces")
            return record.view?.extensionId === sessionBrowserId;
          return key === "extensions" ? record.id === sessionBrowserId : record.extensionId === sessionBrowserId;
        })
      : records,
  ]),
) as typeof allMetadata;

export const registerSessionProvider = (
  workbench: WorkbenchCore,
  input: {
    projectId?: string;
    sessions?: Partial<ExtensionContextBase["sessions"]>;
    resources?: Partial<ExtensionContextBase["resources"]>;
  } = {},
) => {
  const storage = createMemoryStorage({
    indexes: runtime.extensions.find((extension) => extension.id === sessionBrowserId)?.definition.storageIndexes,
  });
  return registerWorkbenchExtensionContributions({
    workbench,
    projectId: input.projectId ?? "project-1",
    metadata: sessionProviderMetadata,
    createKeybindingWhenExpression: buildDashboardWorkbenchWhenExpression,
    createMenuWhenExpression: (contribution) => buildDashboardWorkbenchWhenExpression(contribution.when),
    async executeCommand(commandId, body) {
      const navigationRequests: NavigationTarget[] = [];
      // Handlers run in extension workers, which give a host-marked ctx its surface.
      const ctx = markHostContext(
        makeCommandContext({
          storage,
          params: body.params ?? {},
          overrides: {
            projectId: input.projectId ?? "project-1",
            resource: body.resource,
            sessions: input.sessions,
            resources: input.resources,
            navigation: {
              open: (target) => {
                navigationRequests.push(target);
              },
            },
          },
        }),
      );
      const command = runtime.commands.find((item) => item.id === commandId);
      const handler = runtime.privateHandlers.find((item) => item.id === commandId);
      const value = command
        ? await command.run(ctx, body.params ?? {})
        : await handler?.handler(ctx, body.params ?? {});
      return {
        commandId,
        extensionId: "pstdio.session-browser",
        outcome: { ok: true, status: "success", value, navigationRequests },
      };
    },
  });
};
