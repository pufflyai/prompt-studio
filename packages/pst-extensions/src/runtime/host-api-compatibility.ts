import type { ExtensionApiMode } from "pst-api-contracts/extension-host";
import { parseExtensionApiDeclaration, supportsExtensionApiVersion } from "pst-api-contracts/extension-kernel";

// Keep user sources and already installed extensions working across the 0.7 cleanup.
// An explicit minimum on the new line always wins. Registry releases and author
// declarations are still checked against their actual target API.
export const canLoadExtensionOnHost = (declared: string, hostVersion: string) => {
  if (supportsExtensionApiVersion(declared, hostVersion)) return true;
  if (!Bun.semver.satisfies(hostVersion, "^0.7.0")) return false;
  const minimums = parseExtensionApiDeclaration(declared);
  if (!minimums || minimums.some((version) => version.startsWith("0.7."))) return false;
  return supportsExtensionApiVersion(declared, "0.6.7");
};

export const canLoadOnProvider = (declared: string, mode: ExtensionApiMode) =>
  mode.storage === "legacy"
    ? canLoadExtensionOnHost(declared, mode.apiVersion)
    : supportsExtensionApiVersion(declared, mode.apiVersion);
