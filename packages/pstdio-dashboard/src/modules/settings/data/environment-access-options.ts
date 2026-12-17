import type { ProjectExtensionInstance } from "@pstdio/sdk/api";

export type EnvironmentSource = Pick<
  ProjectExtensionInstance,
  "id" | "extensionId" | "displayName" | "processEnvironment" | "icon" | "enabled"
>;

export function environmentAccessOptions(extensions: EnvironmentSource[]) {
  // Grants address an extension ID. Match the host's enabled source, or its
  // first installed copy if all are disabled, before sorting the labels.
  const sources = new Map<string, EnvironmentSource>();
  for (const entry of extensions) {
    const current = sources.get(entry.extensionId);
    if (!current || (!current.enabled && entry.enabled)) sources.set(entry.extensionId, entry);
  }
  // Keep sources that dropped all requested names so stale grants can be revoked.
  return [...sources.values()].sort(
    (a, b) =>
      Number(Boolean(b.processEnvironment?.length)) - Number(Boolean(a.processEnvironment?.length)) ||
      a.displayName.localeCompare(b.displayName),
  );
}
