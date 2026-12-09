import { getApiClient, getRuntimeApiClient } from "@/lib/api";
import type { PreferenceScopeRef, PreferenceValue } from "@/workbench/public/index";
import { persistWebviewPreference } from "./webview-preference-writes";

// Project and device choices belong to the view's project. App-wide views use the installed route, which needs the id.
export const webviewScope = (scope: PreferenceScopeRef | undefined, projectId: string | undefined) => {
  if (!scope) return undefined;
  if (scope.scope === "repo") throw new Error("Repository preferences are unavailable in extension webviews.");
  // A device value belongs to this view's project; naming another project must not reach it through the installed route.
  if (scope.scope === "device" && (!projectId || (scope.scopeId && scope.scopeId !== projectId)))
    throw new Error("Device preferences belong to this view's project.");
  const projectScoped = scope.scope === "project" || scope.scope === "device";
  return { scope: scope.scope, scopeId: scope.scopeId ?? (projectScoped ? projectId : undefined) };
};

export const createDashboardOwnedPreferences = (input: {
  runtime?: import("@/lib/sync/collections").RuntimeCollections;
  projectId?: string;
  instanceId?: string;
  installName?: string;
}) => {
  const client = (input.runtime ? getRuntimeApiClient(input.runtime) : getApiClient()).extensions;
  const get = (name: string, scope?: PreferenceScopeRef) => {
    const scoped = webviewScope(scope, input.projectId);
    if (input.projectId && input.instanceId)
      return client.projectPreferences.get(input.projectId, input.instanceId, name, scoped);
    if (input.installName) return client.installedPreferences.get(input.installName, name, scoped);
    throw new Error("Preferences require an extension owner.");
  };
  const write = (name: string, value: PreferenceValue, scope: PreferenceScopeRef) => {
    const scoped = webviewScope(scope, input.projectId);
    if (input.projectId && input.instanceId)
      return client.projectPreferences.set(input.projectId, input.instanceId, name, value, scoped);
    if (input.installName) return client.installedPreferences.set(input.installName, name, value, scoped);
    throw new Error("Preferences require an extension owner.");
  };
  return {
    identity: [input.projectId, input.instanceId, input.installName],
    get: async (name: string, scope?: PreferenceScopeRef) => (await get(name, scope)).value,
    set: async (name: string, value: PreferenceValue, scope: PreferenceScopeRef) => {
      await persistWebviewPreference(client, [input.projectId, input.instanceId, input.installName, name, scope], () =>
        write(name, value, scope),
      );
    },
  };
};
