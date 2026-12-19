import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";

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

export const currentPackDetails = (id: string, members: readonly string[]) => ({
  extensionPack: currentPackMembers(id, members),
});
