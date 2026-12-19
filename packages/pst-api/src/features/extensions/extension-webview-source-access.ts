import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { inspectExtensionLoadKey } from "pstdio-extensions";
import type { LoadedExtensionSnapshot } from "./extension-runtime";
import { findCurrentBuildSource, type ManagedWebviewBuildIdentity } from "./extension-webview-build-attempt";
import type { createWebviewBuildBackoff } from "./extension-webview-build-backoff";
import type { CreateExtensionWebviewBuildManagerInput } from "./extension-webview-build-reporters";
import {
  inspectWebviewLoadKey,
  inspectWebviewSource,
  isWebviewSnapshotCurrent,
} from "./extension-webview-source-inspection";
import { loadCurrentWebviewSource } from "./extension-webview-source-load";

// Read one source per check rather than repeatedly scanning the installed list.
const installedSourceGetter = (input: CreateExtensionWebviewBuildManagerInput) =>
  input.getInstalledSource ??
  (async (id: string) => (await input.listInstalledSources()).find((row) => row.id === id) ?? null);
const currentSourceLoader =
  (
    input: CreateExtensionWebviewBuildManagerInput,
    backoff: ReturnType<typeof createWebviewBuildBackoff>,
    loadSource: Parameters<typeof loadCurrentWebviewSource>[0]["loadSource"],
    getInstalledSource: ReturnType<typeof installedSourceGetter>,
    isDisposed: () => boolean,
  ) =>
  async (installedExtensionId: string, validatedSource?: LoadedExtensionSnapshot) => {
    if (isDisposed()) return null;
    const current = await loadCurrentWebviewSource({
      backoff,
      installedExtensionId,
      getInstalledSource,
      loadSource,
      onError: input.onError,
      validatedSource,
      isSnapshotCurrent: input.loadSource ? undefined : isWebviewSnapshotCurrent,
      inspectLoadKey: input.loadSource
        ? (path) => inspectExtensionLoadKey(path, input.extensionApiMode ?? legacyExtensionApi)
        : (path) => inspectWebviewLoadKey(path, input.extensionApiMode ?? legacyExtensionApi),
    });
    return isDisposed() ? null : current;
  };

export const createWebviewSourceAccess = (
  input: CreateExtensionWebviewBuildManagerInput,
  backoff: ReturnType<typeof createWebviewBuildBackoff>,
  isDisposed: () => boolean,
) => {
  const mode = input.extensionApiMode ?? legacyExtensionApi;
  const load =
    input.loadSource ?? input.inspectSource ?? ((path: string) => inspectWebviewSource(path, undefined, mode));
  const getInstalledSource = installedSourceGetter(input);
  const loadCurrentSource = currentSourceLoader(input, backoff, load, getInstalledSource, isDisposed);
  const findCurrentSource = (identity: ManagedWebviewBuildIdentity) =>
    findCurrentBuildSource(
      loadCurrentSource,
      identity,
      input.loadSource ? (path) => inspectExtensionLoadKey(path, mode) : (path) => inspectWebviewLoadKey(path, mode),
    );
  return { getInstalledSource, loadCurrentSource, findCurrentSource };
};
