import { canonicalExtensionId } from "./extension-identity.ts";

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

export const selectExtensionUpgradeCandidates = <
  T extends { extensionId: string; canUpgrade: boolean; hasPublishedAlternative?: boolean },
>(
  extensions: T[],
) => {
  const localProviders = new Set(
    extensions
      .filter((extension) => extension.hasPublishedAlternative)
      .map(({ extensionId }) => canonicalExtensionId(extensionId)),
  );
  return extensions.filter(
    ({ extensionId, canUpgrade, hasPublishedAlternative }) =>
      hasPublishedAlternative || (canUpgrade && !localProviders.has(canonicalExtensionId(extensionId))),
  );
};
