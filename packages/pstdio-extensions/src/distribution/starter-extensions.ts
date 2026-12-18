import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const starterExtensionIds = ["pstdio.home", "pstdio.session-browser", "pstdio.onboarding", "pstdio.skills"];

export const workspaceExtensions = (root: string) => {
  const directory = join(root, "extensions");
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name, "package.json");
    if (!entry.isDirectory() || !existsSync(path)) return [];
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    if (!manifest.publisher || !(manifest.engines?.pstdio ?? manifest.engines?.pst)) return [];
    return [
      { id: `${manifest.publisher}.${manifest.name}`, name: String(manifest.name), dir: `extensions/${entry.name}` },
    ];
  });
};

export const workspaceStarters = (root: string) => {
  const packages = workspaceExtensions(root);
  return starterExtensionIds.map((id) => {
    const matches = packages.filter((entry) => entry.id === id);
    if (matches.length !== 1) throw new Error(`Expected one workspace extension for ${id}`);
    return matches[0]!;
  });
};
