import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import { packagedExtensionCatalog } from "./extension-catalog";

// Published and already installed packs can outlive a tool's retirement.
// Only change membership for the affected host packs, leaving independent packs intact.
const retired = new Map([["pstdio.reports", ["pstdio.code", "pstdio.planning"]]]);

export const isRetiredExtension = (id: string) => retired.has(canonicalExtensionId(id));

export const currentPackMembers = (packId: string, members: readonly string[]) =>
  members.filter((member) => !retired.get(canonicalExtensionId(member))?.includes(canonicalExtensionId(packId)));

export const currentPackDetails = (id: string, members: readonly string[]) => {
  const extensionPack = currentPackMembers(id, members);
  if (extensionPack.length === members.length) return { extensionPack };
  const entry = packagedExtensionCatalog.extensions.find((entry) => entry.extensionId === id);
  return { extensionPack, ...(entry && { description: entry.description }) };
};
