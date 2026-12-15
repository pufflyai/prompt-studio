import type { CommandExecuteRequest, UpgradeProjectExtensionResponse } from "@pstdio/sdk/api";
import type { ScopedQuery } from "@pstdio/sdk/extensions";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import type { ExtensionUpgradeReviewResolution } from "pstdio-api-contracts";
import { useEffect, useSyncExternalStore } from "react";
import { addLocalExtensionFolder } from "./api";
import { getAutomationPreferences } from "./automation-preferences";
import { mergeExtensionInventory } from "./extension-inventory";
import {
  type ExtensionSettingTarget,
  getExtensionSettingOperations,
  type SettingIdentity,
} from "./extension-setting-operations";
import { publishExtensionCommandEvent } from "./extension-webview-broadcast";
import { getProjectExtensionQueries } from "./project-extension-queries";
import { readDroppedFolder } from "./read-dropped-folder";
import { trackExtensionSourceChange, useExtensionMutation } from "./use-extension-mutation";
import { surfaceWebviewCommandOutcome } from "./webview-command-outcome";

const useCatalogQuery = <T>(query: ScopedQuery<T>, active: boolean) => {
  const snapshot = useScopedQuery(query, active);
  return {
    ...snapshot,
    isLoading: active && snapshot.data === undefined && !snapshot.error,
    isSuccess: snapshot.data !== undefined && !snapshot.error,
  };
};
export const useProjectExtensionMetadata = (projectId: string | undefined) =>
  useCatalogQuery(getProjectExtensionQueries(projectId).metadata, Boolean(projectId));
export const useProjectExtensions = (projectId: string | undefined) => {
  const queries = getProjectExtensionQueries(projectId);
  const completeQuery = queries.extensions;
  const installedQuery = queries.installed;
  const complete = useCatalogQuery(completeQuery, Boolean(projectId));
  const installed = useCatalogQuery(installedQuery, Boolean(projectId));
  const data = mergeExtensionInventory(installed.data, complete.data);
  useEffect(() => {
    if (!complete.data || complete.fetching || completeQuery.getSnapshot().error || installedQuery.isDisposed()) return;
    const local = installedQuery.getSnapshot().data;
    // The full read may have populated the policy cache after the installed read checked it.
    if (
      !local ||
      local.extensions.some(
        ({ choiceRestriction, sourceRestriction }) =>
          choiceRestriction === "policy-unavailable" || sourceRestriction === "policy-unavailable",
      )
    )
      installedQuery.invalidate();
  }, [complete.data, complete.fetching, completeQuery, installedQuery]);
  return {
    ...installed,
    data,
    isLoading: !data && installed.isLoading,
    error: data === undefined ? installed.error : undefined,
    marketplaceReady: !projectId || complete.data !== undefined,
    marketplaceError: complete.error,
    retryMarketplace: complete.refresh,
  };
};
export const useExtensionContributions = (projectId: string | undefined, instanceId: string | undefined) =>
  useCatalogQuery(getProjectExtensionQueries(projectId).contributions(instanceId), Boolean(projectId && instanceId));
export const useMarketplaceExtensionContributions = (projectId: string | undefined, installName: string | undefined) =>
  useCatalogQuery(getProjectExtensionQueries(projectId).marketplace(installName), Boolean(projectId && installName));
export const useProjectExtensionSettings = (target: ExtensionSettingTarget) => {
  const { projectId, instanceId, installName, installedExtensionId } = target;
  const settings = getExtensionSettingOperations();
  const query = getProjectExtensionQueries(projectId).settings(instanceId);
  const snapshot = useCatalogQuery(query, Boolean(projectId && instanceId));
  useSyncExternalStore(settings.subscribe, settings.snapshot, settings.snapshot);
  useEffect(() => {
    if (!projectId || !instanceId) return;
    return settings.observe({
      target: { projectId, instanceId, installName, installedExtensionId },
      current: (key) => query.getSnapshot().data?.settings.find((setting) => setting.key === key),
      accept(record) {
        const current = query.getSnapshot().data;
        if (!current || query.isDisposed()) return;
        query.cancel();
        query.accept({
          settings: current.settings.map((setting) => (setting.key === record.key ? record : setting)),
        });
      },
    });
  }, [query, settings, projectId, instanceId, installName, installedExtensionId]);
  return {
    ...snapshot,
    data: snapshot.data && { settings: snapshot.data.settings.map((record) => settings.project(target, record)) },
  };
};

export const useInstallMarketplaceExtension = (projectId: string | undefined) =>
  useExtensionMutation(projectId, "install", {
    run: ({ installName, force }: { installName: string; force?: boolean }, { api, projectId }) =>
      api.extensions.install(projectId, { source: { kind: "catalog", name: installName }, force }),
    accept: (result, _value, cache) => cache.storeExtension(result.extension),
  });
export const useAddLocalExtensionFolder = (projectId: string | undefined) =>
  useExtensionMutation(projectId, "add-folder", {
    run: async ({ directory, force }: { directory: FileSystemDirectoryEntry; force: boolean }, target) => {
      const folder = await readDroppedFolder(directory);
      target.assertCurrent();
      return addLocalExtensionFolder(target.projectId, { ...folder, force }, target.api);
    },
    accept: (result, _value, cache) => cache.storeExtension(result.extension),
  });
/** Installs a host folder. A linked folder, such as one synced by OneDrive, offers its later edits as updates. */
export const useInstallHostFolder = (projectId: string | undefined) =>
  useExtensionMutation(projectId, "host-folder", {
    run: ({ path, link, force }: { path: string; link: boolean; force: boolean }, target) =>
      target.api.extensions.install(target.projectId, { source: { kind: "host-folder", path, link }, force }),
    accept: (result, _value, cache) => cache.storeExtension(result.extension),
  });
export const useSetProjectExtensionEnabled = (projectId: string | undefined) =>
  useExtensionMutation(projectId, "enabled", {
    run: ({ instanceId, enabled }: { instanceId: string; enabled: boolean }, { api, projectId }) =>
      api.extensions.setEnabled(projectId, instanceId, enabled),
    accept: (extension, _value, cache) => cache.storeExtension(extension),
  });
export const useSetExtensionAutomationEnabled = (projectId: string | undefined) =>
  useExtensionMutation(projectId, "automation", {
    run: (input: { instanceId: string; automationId: string; enabled: boolean }, target) =>
      getAutomationPreferences(target.owner).update(target.projectId, input, target.assertCurrent),
  });
export const useReloadProjectExtension = (projectId: string | undefined) =>
  useExtensionMutation(projectId, "reload", {
    run: ({ instanceId, title }: { instanceId: string; title: string }, target) =>
      trackExtensionSourceChange(target, { instanceId, title }, () =>
        target.api.extensions.reload(target.projectId, instanceId),
      ),
    accept: (_result, _value, cache) => cache.refresh(),
  });
export const useUpgradeProjectExtension = (projectId: string | undefined) =>
  useExtensionMutation(projectId, "upgrade", {
    run: (
      {
        instanceId,
        schedule,
      }: {
        instanceId: string;
        schedule?: (send: () => Promise<UpgradeProjectExtensionResponse>) => Promise<UpgradeProjectExtensionResponse>;
      },
      { api, projectId, assertCurrent },
    ) => {
      const send = () => {
        assertCurrent();
        return api.extensions.upgradeProject(projectId, instanceId);
      };
      return schedule ? schedule(send) : send();
    },
    accept: (result, _value, cache) => cache.acceptUpgrade(result.extension),
  });
export const useApplyExtensionUpgradeReview = (projectId: string | undefined) =>
  useExtensionMutation(projectId, "apply-upgrade-review", {
    run: (
      input: {
        instanceId: string;
        id: string;
        resolutions: ExtensionUpgradeReviewResolution[];
        usePublished?: boolean;
        revision: string;
        title: string;
      },
      target,
    ) =>
      trackExtensionSourceChange(target, { instanceId: input.instanceId, title: input.title }, () =>
        target.api.extensions.reviewUpgrade(target.projectId, input.instanceId, {
          action: "apply",
          id: input.id,
          resolutions: input.resolutions,
          usePublished: input.usePublished,
          revision: input.revision,
        }),
      ),
    accept: (result, value, cache) =>
      value.instanceId === result.upgrade.extension.id
        ? cache.acceptUpgrade(result.upgrade.extension)
        : cache.refresh(),
  });
export const useUpdateProjectExtensionSetting = (projectId: string | undefined) =>
  useExtensionMutation(projectId, "setting", {
    run: (
      { target, setting, value }: { target: ExtensionSettingTarget; setting: SettingIdentity; value: unknown },
      { projectId, owner, assertCurrent },
    ) => getExtensionSettingOperations(owner).update({ ...target, projectId }, setting, value, assertCurrent),
  });
export const useUninstallProjectExtension = (projectId: string | undefined) =>
  useExtensionMutation(projectId, "uninstall", {
    run: (input: { instanceId: string; title: string; deleteUserData?: boolean }, target) =>
      trackExtensionSourceChange(
        target,
        { ...input, draft: { instanceId: input.instanceId, deleteUserData: input.deleteUserData === true } },
        () => target.api.extensions.uninstall(target.projectId, input.instanceId, input.deleteUserData),
      ),
    accept: (_result, variables, cache) => cache.removeExtension(variables.instanceId),
  });
export const useExecuteExtensionCommand = (
  projectId: string | undefined,
  showNotice: Parameters<typeof surfaceWebviewCommandOutcome>[1],
  requireReload?: Parameters<typeof surfaceWebviewCommandOutcome>[2],
) =>
  useExtensionMutation(projectId, "execute", {
    run: (
      {
        commandId,
        body,
        signal,
      }: {
        commandId: string;
        body: Omit<CommandExecuteRequest, "projectId">;
        signal?: AbortSignal;
        canPresent?(): boolean;
      },
      { api, projectId },
    ) => api.extensions.execute(commandId, { ...body, projectId }, { signal }),
    accept: (response, { body, canPresent }, _cache, { projectId, owner }) => {
      const present = canPresent ? canPresent() : body.requireReadOnly !== true;
      publishExtensionCommandEvent(response, { projectId }, owner, present ? undefined : { publishOutcome: false });
      if (present) surfaceWebviewCommandOutcome(response, showNotice, requireReload);
    },
  });
