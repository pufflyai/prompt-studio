import type { RecordFileScope } from "./extension-kernel";

export * from "./extension-host-context.ts";
// Private host contracts. These are not re-exported through the public SDK.
export * from "./extension-identity.ts";
export { createExtensionUpgradePool } from "./extension-upgrade-pool.ts";
export * from "./extension-webview-path.ts";
export { legacyResourceOwner } from "./legacy-resource-owner.ts";

export const isLoopbackExtensionConnectionHost = (hostname: string) =>
  hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "::1";

export const readExtensionConnectionOrigin = (value: unknown) => {
  if (typeof value !== "string") return undefined;
  const url = URL.parse(value);
  if (!url || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return undefined;
  if (url.protocol === "https:" || (url.protocol === "http:" && isLoopbackExtensionConnectionHost(url.hostname)))
    return url.origin;
};

export const extensionUpgradeNeedsReviewCode = "extension_upgrade_needs_review";
export const extensionReloadRequiredCode = "extension_reload_required";
export type ExtensionReloadTarget = { extensionId: string; instanceId?: string };

// A published alternative requires a separate decision to switch sources.
export const selectExtensionUpgradeCandidates = <T extends { canUpgrade: boolean }>(extensions: T[]) =>
  extensions.filter(({ canUpgrade }) => canUpgrade);

// A legacy manifest can already use unrelated pst keys. Only engines.pst alone opts in.
export const usesShortManifest = (raw: Record<string, unknown>) => {
  const engines = raw.engines as Record<string, unknown> | undefined;
  return engines?.pstdio === undefined && engines?.pst !== undefined;
};

// A reviewed switch can leave a published installation alongside a local checkout.
export const isReviewedInstallName = (name: string) =>
  /^published-[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(name);

/** The project owner is host-bound. A group never chooses a project or another extension. */
export const recordFileGroup = (scope?: RecordFileScope) => {
  if (scope === undefined || scope?.type === "project") return undefined;
  if (
    !scope ||
    typeof scope.type !== "string" ||
    !scope.type.trim() ||
    !("id" in scope) ||
    typeof scope.id !== "string" ||
    !scope.id.trim()
  )
    throw new Error("File scope requires a type and id");
  return { scopeType: scope.type, scopeId: scope.id };
};

/** A declaration names the collection. Only the bound host supplies its project. */
export const projectCollectionPrefix = (projectId: string, collection: string) => {
  if (typeof collection !== "string" || !collection || collection.includes("\0"))
    throw new Error("Invalid collection name");
  return `${JSON.stringify(["project", projectId, "collection", collection]).slice(0, -1)},`;
};
