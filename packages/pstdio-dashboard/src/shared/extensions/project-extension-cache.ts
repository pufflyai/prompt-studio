import type {
  ListProjectExtensionsResponse,
  ProjectExtensionInstance,
  WorkbenchExtensionAutomationRecord,
} from "@pstdio/sdk/api";
import { viewDataEvents } from "@pstdio/sdk/extensions";
import type { QueryClient } from "@tanstack/react-query";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import { invalidateWorkspaceProviders, workspaceProvidersQueryKey } from "@/shared/workspaces/workspace-providers";
import { getProjectExtensionQueries } from "./project-extension-queries";
import type { DashboardExtensionMetadata } from "./types";

export const invalidateExtensionQueries = (
  queryClient: QueryClient,
  projectId: string | undefined,
  queries = getDashboardScopedQueries(),
) => {
  queries.invalidate({ type: "changed", id: viewDataEvents.extensionCatalogChanged.id, projectId });
  return invalidateExtensionAuxiliaryQueries(queryClient, projectId);
};
export const invalidateExtensionAuxiliaryQueries = (queryClient: QueryClient, projectId: string | undefined) =>
  Promise.all([
    invalidateWorkspaceProviders(queryClient, projectId),
    queryClient.invalidateQueries({ queryKey: ["agents-info"] }),
    queryClient.invalidateQueries({ queryKey: ["agent-models"] }),
    queryClient.invalidateQueries({ queryKey: ["extension-connections"] }),
    // Reloaded source has a new identity, so a grant shown for the old one no longer applies.
    queryClient.invalidateQueries({ queryKey: ["extension-process-environment"] }),
  ]);

const replaceAutomation = (
  current: DashboardExtensionMetadata | undefined,
  automation: WorkbenchExtensionAutomationRecord,
  instanceId: string,
) => {
  if (!current) return current;
  let found = false;
  const automations = (current.automations ?? []).map((entry) => {
    if (entry.id !== automation.id || entry.extensionInstanceId !== instanceId) return entry;
    found = true;
    return automation;
  });
  return { ...current, automations: found ? automations : [...automations, automation] };
};

// Mutation DTOs describe their own operation. Inventory owns cross-project policy metadata.
const retainRestrictions = (extension: ProjectExtensionInstance, current?: ProjectExtensionInstance) => {
  if (!current || current.installedExtensionId !== extension.installedExtensionId) return extension;
  return {
    ...extension,
    ...(current.choiceRestriction && { choiceRestriction: current.choiceRestriction }),
    ...(current.sourceRestriction && {
      sourceRestriction: current.sourceRestriction,
      canUpgrade: false,
      hasPublishedAlternative: false,
    }),
  };
};

export const createProjectExtensionCache = (
  queryClient: QueryClient,
  projectId: string | undefined,
  queries = getDashboardScopedQueries(),
  input: { instanceId?: string } = {},
) => {
  const catalog = getProjectExtensionQueries(projectId, { queries });
  const metadataQuery = catalog.metadata;
  const stopMetadata = metadataQuery.subscribe(() => {}, { automatic: false });
  const extensionsQuery = catalog.extensions;
  const stopExtensions = extensionsQuery.subscribe(() => {}, { automatic: false });
  const installedQuery = catalog.installed;
  const stopInstalled = installedQuery.subscribe(() => {}, { automatic: false });
  const inventories = [extensionsQuery, installedQuery];
  const contribution = input.instanceId ? catalog.contributions(input.instanceId) : undefined;
  const stopContribution = contribution?.subscribe(() => {}, { automatic: false });
  const settings = input.instanceId ? catalog.settings(input.instanceId) : undefined;
  const stopSettings = settings?.subscribe(() => {}, { automatic: false });
  let closed = false;
  const valid = () => !closed && !metadataQuery.isDisposed() && inventories.every((query) => !query.isDisposed());
  const updateInventories = (
    update: (current: ListProjectExtensionsResponse<true>) => ListProjectExtensionsResponse<true>,
  ) => {
    for (const query of inventories) {
      query.cancel();
      const current = query.getSnapshot().data;
      if (current) query.accept(update(current));
    }
  };
  const cancelWorkspaceReads = () => queryClient.cancelQueries({ queryKey: workspaceProvidersQueryKey(projectId) });
  const refresh = () => {
    if (valid()) void invalidateExtensionQueries(queryClient, projectId, queries);
  };
  return {
    get active() {
      return valid();
    },
    dispose() {
      if (closed) return;
      closed = true;
      stopMetadata();
      stopExtensions();
      stopInstalled();
      stopContribution?.();
      stopSettings?.();
    },
    refresh,
    invalidateSettings(instanceId: string) {
      if (valid()) (instanceId === input.instanceId ? settings : catalog.settings(instanceId))?.invalidate();
    },
    acceptUpgrade(extension: ProjectExtensionInstance) {
      if (!valid()) return;
      updateInventories((current) => ({
        ...current,
        // Uninstall, enablement and settings have their own mutation owners.
        extensions: current.extensions.map((row) =>
          row.id === extension.id
            ? { ...retainRestrictions(extension, row), enabled: row.enabled, config: row.config }
            : row,
        ),
      }));
      refresh();
    },
    async storeExtension(extension: ProjectExtensionInstance) {
      if (!valid()) return;
      await cancelWorkspaceReads();
      if (!valid()) return;
      updateInventories((current) => ({
        ...current,
        extensions: [
          ...current.extensions.filter((entry) => entry.id !== extension.id),
          retainRestrictions(
            extension,
            current.extensions.find((entry) => entry.id === extension.id),
          ),
        ],
        marketplace: current.marketplace.map((entry) =>
          entry.installName === extension.installName ? { ...entry, installed: true } : entry,
        ),
      }));
      refresh();
    },
    async removeExtension(instanceId: string) {
      if (!valid()) return;
      await cancelWorkspaceReads();
      if (!valid()) return;
      updateInventories((current) => {
        const removed = current.extensions.find((extension) => extension.id === instanceId);
        if (!removed) return current;
        const extensions = current.extensions.filter((extension) => extension.id !== instanceId);
        const stillInstalled = extensions.some((extension) => extension.installName === removed.installName);
        return {
          ...current,
          extensions,
          marketplace: current.marketplace.map((entry) =>
            entry.installName === removed.installName ? { ...entry, installed: stillInstalled } : entry,
          ),
        };
      });
      refresh();
    },
    async storeAutomation(instanceId: string, automation: WorkbenchExtensionAutomationRecord) {
      if (!valid()) return;
      await cancelWorkspaceReads();
      if (!valid()) return;
      const detailQuery = instanceId === input.instanceId ? contribution! : catalog.contributions(instanceId);
      metadataQuery.cancel();
      detailQuery.cancel();
      const current = metadataQuery.getSnapshot().data;
      const contributions = detailQuery.getSnapshot().data;
      // Disabled extensions retain their complete automation inventory in their detail query.
      const complete =
        current && contributions?.automations
          ? {
              ...current,
              automations: [
                ...(current.automations ?? []).filter((entry) => entry.extensionInstanceId !== instanceId),
                ...contributions.automations,
              ],
            }
          : current;
      const metadata = replaceAutomation(complete, automation, instanceId);
      const detail = replaceAutomation(contributions, automation, instanceId);
      if (metadata) metadataQuery.accept(metadata);
      if (detail) detailQuery.accept(detail);
      refresh();
    },
  };
};
