import { join } from "node:path";
import { readAcceptedRevision } from "pst-extensions";
import { z } from "zod";
import { traceSetupPhase } from "../../lib/setup-phase";
import {
  installRepoDefaultExtensions,
  registerInstalledExtensionSources,
  resolveDefaultExtensionsConfig,
} from "../extensions/default-extensions";
import { hashExtensionSourceAsync } from "../extensions/extension-runtime";
import type { InstalledExtensionSource } from "../extensions/install-extension-source-types";
import { syncRepoExtensionsForProject } from "../extensions/repo-extensions";
import type { ProjectsRouteDeps } from "./deps";
import { publishedChoices } from "./project-extension-setup";

const receipt = z.object({
  name: z.string(),
  path: z.string(),
  id: z.string(),
  hash: z.string(),
  revision: z.string(),
});

// Keep the installer’s decision on this device until discovery completes. A copied folder
// cannot supply a receipt, and replacing the source after an interruption invalidates it.
const pendingRepoDefaults = async (deps: ProjectsRouteDeps, projectId: string, workspaceId: string) => {
  const key = {
    scope: "project" as const,
    scope_id: projectId,
    extension_id: "pstdio",
    key: `pending-repo-defaults:${workspaceId}`,
  };
  const saved = await deps.preferencesDBService.get(key);
  const receipts = receipt.array().safeParse(saved?.value).data ?? [];
  return {
    async record(entry: z.infer<typeof receipt>) {
      receipts.push(entry);
      await deps.preferencesDBService.set({ ...key, project_id: projectId, sync: "device", value: receipts });
    },
    async recover(rootPath: string, skipped: string[], defaults: Map<string, string>) {
      for (const { name, path, id, hash, revision } of receipts) {
        if (!skipped.includes(name) || path !== join(rootPath, ".pstdio", "extensions", name)) continue;
        if (
          (await readAcceptedRevision(path, deps.extensionApiMode))?.id === revision &&
          (await hashExtensionSourceAsync(path)) === hash
        )
          defaults.set(name, id);
      }
    },
    async clear() {
      if (saved || receipts.length) await deps.preferencesDBService.remove(key);
    },
  };
};

export const setupRepoExtensions = async (
  deps: ProjectsRouteDeps,
  context: { project_id: string; workspace_id: string },
  rootPath: string,
  restricted: boolean,
) => {
  const { project_id: projectId, workspace_id: workspaceId } = context;
  const defaults = await traceSetupPhase("project.defaults", context, () =>
    resolveDefaultExtensionsConfig(process.env),
  );
  const installedDefaults = new Map<string, InstalledExtensionSource>();
  const defaultsByName = new Map<string, string>();
  const pending = restricted ? await pendingRepoDefaults(deps, projectId, workspaceId) : undefined;
  const { skipped } = await traceSetupPhase("project.repo_extensions", context, () =>
    installRepoDefaultExtensions({
      extensionApiMode: deps.extensionApiMode,
      defaultExtensions: defaults.defaultExtensions,
      repoPath: rootPath,
      releaseRef: deps.extensionUpgradeService?.releaseRef,
      beforePromote: async (source) => {
        if (source.preparedRevision)
          await pending?.record({
            name: source.installName,
            path: source.targetPath,
            id: source.metadata.id,
            hash: source.sourceHash,
            revision: source.preparedRevision.id,
          });
      },
      registerInstalledSources: async (installed) => {
        await registerInstalledExtensionSources(deps.extensionService, installed);
        for (const source of installed) {
          defaultsByName.set(source.installName, source.metadata.id);
          if (!restricted) installedDefaults.set(source.targetPath, source);
        }
      },
    }),
  );
  // Repo defaults are installed after the user defaults. Respect shared choices before importing either copy.
  await pending?.recover(rootPath, skipped, defaultsByName);
  if (restricted && defaultsByName.size) {
    const choices = await publishedChoices(deps, projectId, [...defaultsByName.values()]);
    for (const [name, id] of defaultsByName) if (choices.has(id)) defaultsByName.delete(name);
  }
  await traceSetupPhase("project.repo_sync", context, () =>
    syncRepoExtensionsForProject({
      extensionApiMode: deps.extensionApiMode,
      extensionService: deps.extensionService,
      installedExtensionSourcesService: deps.installedExtensionSourcesService,
      installedDefaults,
      projectId,
      repoPath: rootPath,
      // Register recovered folders without executing them. Adoption below can also
      // complete a registration interrupted before its first successful enable.
      enable: restricted ? () => false : undefined,
    }),
  );
  if (restricted && defaultsByName.size) {
    const sources = await deps.extensionService.listProjectExtensionInstances(projectId);
    for (const [name, id] of defaultsByName) {
      const path = join(rootPath, ".pstdio", "extensions", name);
      const source = sources.find(
        ({ installedSource }) => installedSource.source_path === path && installedSource.extension_id === id,
      );
      if (source && !source.instance.enabled)
        await deps.extensionService.adoptDefaultSourceForProject(projectId, source.installedSource.id);
    }
  }
  await pending?.clear();
};
