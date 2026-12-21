import { join } from "node:path";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { writeExtension } from "../../extensions/default-extensions-test-fixtures";
import { hashExtensionSource, loadExtensionSource } from "../../extensions/extension-runtime";

export const enableSkillSource = async (
  handle: EndpointApp,
  projectId: string,
  sourcePath: string,
  installName: string,
) => {
  const loaded = await loadExtensionSource(sourcePath, { extensionApiMode: handle.deps.extensionApiMode });
  await handle.deps.extensionService.enableInstalledSourceForProject({
    projectId,
    installName,
    displayName: loaded.metadata.displayName,
    extensionId: loaded.metadata.id,
    manifest: loaded.manifest,
    name: loaded.metadata.name,
    sourceHash: hashExtensionSource(sourcePath),
    sourcePath,
    version: loaded.metadata.version ?? null,
  });
};

export const seedRecordSkills = async (
  handle: EndpointApp,
  sourcePath: string,
  projectId: string,
  names: Array<string | { name: string; description: string; content: string }>,
) => {
  await enableSkillSource(handle, projectId, sourcePath, "skill-browser");
  const owner = { projectId, ownerId: "pstdio.skill-browser" };
  const service = handle.deps.recordsService!;
  await service.registerKinds({ ...owner, kinds: { skill: { indexes: [{ equality: ["name"] }] } } });
  await service.forOwner(owner).commit({
    operationId: "seed",
    edits: names.map((row) => {
      const { name, description, content } =
        typeof row === "string" ? { name: row, description: "A skill", content: `# ${row}` } : row;
      return {
        id: `skill:${name}`,
        kind: "skill",
        replace: { name, description, files: { "SKILL.md": content } },
      };
    }),
  });
};

export const writeRecordSkillSource = async (root: string, handle: EndpointApp) => {
  const sourcePath = join(root, "skill-browser");
  writeExtension(sourcePath, "skill-browser", undefined, `^${handle.deps.extensionApiMode.apiVersion}`);
  await Bun.write(
    join(sourcePath, "extension.ts"),
    `export default {
 storage:{kinds:{skill:{indexes:[{equality:["name"]}]}}},
 skills:[{id:"declared",ref:{kind:"skill",id:"declared"},from:{records:{kind:"skill"}}}]
};`,
  );
  return sourcePath;
};
