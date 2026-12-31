import type { ProjectExtensionInstance } from "pstdio-api-contracts";

type Installed = Pick<
  ProjectExtensionInstance,
  "extensionId" | "displayName" | "version" | "icon" | "releaseHighlight"
>;

export const installedHighlights = (extensions: Installed[], coreNotes: string[] = []) => {
  const versions = new Set<string>();
  const summaries = new Set(coreNotes);
  return extensions
    .flatMap(({ extensionId, displayName, version, icon, releaseHighlight }) => {
      const id = `${extensionId}@${version}`;
      if (!version || !releaseHighlight || versions.has(id) || summaries.has(releaseHighlight.summary)) return [];
      versions.add(id);
      summaries.add(releaseHighlight.summary);
      return [{ id, name: displayName, version, icon, ...releaseHighlight }];
    })
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || a.name.localeCompare(b.name));
};
