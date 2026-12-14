import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import { packagedExtensionCatalog } from "./extension-catalog";

// Installed and published packs can predate a change in membership.
// Removing a tool from one pack doesn't retire it from the catalog.
const retired = new Set(["pstdio.reports"]);
const removedMembers = new Map([
  ["pstdio.code", new Set([...retired, "pstdio.artifacts", "pstdio.pstdio-skill-browser"])],
  ["pstdio.planning", retired],
]);

export const isRetiredExtension = (id: string) => retired.has(canonicalExtensionId(id));

export const currentPackMembers = (packId: string, members: readonly string[]) => {
  const removed = removedMembers.get(canonicalExtensionId(packId));
  return members.filter((member) => !removed?.has(canonicalExtensionId(member)));
};

export const currentPackDetails = (id: string, members: readonly string[]) => {
  const extensionPack = currentPackMembers(id, members);
  if (extensionPack.length === members.length) return { extensionPack };
  const entry = packagedExtensionCatalog.extensions.find((entry) => entry.extensionId === id);
  return { extensionPack, ...(entry && { description: entry.description }) };
};
