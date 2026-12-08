import { relocateFilePath } from "@pstdio/ui-core/workbench";
import { useState } from "react";
import { initialResources, type Resource } from "./workbench-model";

interface FileFixture {
  path: string;
  resourceId?: string;
  baseline?: string;
  text?: string;
}

const handoff = initialResources.find(({ id }) => id === "handoff")?.text;
const readme = "# Prompt Studio\n\nSee notes/release-notes.md for the current release.";
const directories = ["notes", "notes/archive", "src"];
const files: FileFixture[] = [
  { path: "README.md", baseline: readme, text: readme },
  { path: "notes/release-notes.md", resourceId: "release", baseline: "# UI Core release\n\nDraft release notes." },
  { path: "notes/release-checklist.md", resourceId: "checklist" },
  { path: "notes/handoff.md", resourceId: "handoff", baseline: handoff },
  { path: "notes/old-checklist.md", baseline: "# Old checklist\n\n- Review the previous release" },
  {
    path: "src/workbench.ts",
    baseline: 'export const defaultPage = "notes";\n',
    text: 'export const defaultPage = "home";\nexport const workspaceViews = ["files", "diff"];\n',
  },
];

export const useWorkspaceFiles = (
  resources: readonly Resource[],
  onEditResource: (id: string, text: string) => void,
) => {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [locations, setLocations] = useState<Record<string, string>>({});
  const currentPath = (path: string) => locations[path] ?? path;
  const fixtureFor = (path: string) => files.find((file) => currentPath(file.path) === path);
  return {
    directories: directories.map(currentPath),
    entries: files.map(({ path, baseline, resourceId, text }) => ({
      id: path,
      path: currentPath(path),
      language: path.endsWith(".ts") ? "typescript" : "markdown",
      baseline,
      text: resourceId ? resources.find(({ id }) => id === resourceId)?.text : (drafts[path] ?? text),
    })),
    onEdit: (path: string, text: string) => {
      const fixture = fixtureFor(path);
      if (!fixture) return;
      if (fixture.resourceId) onEditResource(fixture.resourceId, text);
      else setDrafts((current) => ({ ...current, [fixture.path]: text }));
    },
    onMove: (path: string, destination: string) => {
      const entries = [...directories, ...files.map((file) => file.path)];
      setLocations((current) =>
        Object.fromEntries(
          entries.map((original) => [original, relocateFilePath(current[original] ?? original, path, destination)]),
        ),
      );
    },
  };
};
