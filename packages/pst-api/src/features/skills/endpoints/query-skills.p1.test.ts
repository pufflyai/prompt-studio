import { expect } from "bun:test";
import { join } from "node:path";
import { testProjectHome } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { writeExtension } from "../../extensions/default-extensions-test-fixtures";
import { enableSkillSource } from "./skill-source.fixture";

const seedRecordSkills = async (handle: EndpointApp, sourcePath: string, projectId: string, names: string[]) => {
  await enableSkillSource(handle, projectId, sourcePath, "skill-browser");
  const owner = { projectId, ownerId: "pstdio.skill-browser" };
  const service = handle.deps.recordsService!;
  await service.registerKinds({ ...owner, kinds: { skill: { indexes: [{ equality: ["name"] }] } } });
  await service.forOwner(owner).commit({
    operationId: "seed",
    edits: names.map((name) => ({
      id: `skill:${name}`,
      kind: "skill",
      replace: { name, description: "A skill", files: { "SKILL.md": `# ${name}` } },
    })),
  });
};

testProjectHome(
  "skill queries page resolved skills with canonical fields and a terminal null",
  async ({ open, root }) => {
    const handle = await open();
    const { app, deps, close } = handle;
    try {
      await handle.startupSettled;
      const project = await deps.projectService.create({ name: "Skill pages" });
      const other = await deps.projectService.create({ name: "Other skills" });
      const names = Array.from({ length: 52 }, (_, i) => `skill-${i}`);
      const legacyStorage = deps.skillService.storage === "legacy";
      if (deps.skillService.storage === "legacy") {
        for (const name of names)
          await deps.skillService.create({ project_id: project.id, name, description: "A skill", files: [] });
        await deps.skillService.create({ project_id: other.id, name: "other", description: "Other", files: [] });
      } else {
        const sourcePath = join(root, "skill-browser");
        writeExtension(sourcePath, "skill-browser", undefined, `^${deps.extensionApiMode.apiVersion}`);
        await Bun.write(
          join(sourcePath, "extension.ts"),
          `export default {
 storage:{kinds:{skill:{indexes:[{equality:["name"]}]}}},
 skills:[{id:"declared",ref:{kind:"skill",id:"declared"},from:{records:{kind:"skill"}}}]
};`,
        );
        await seedRecordSkills(handle, sourcePath, project.id, names);
        await seedRecordSkills(handle, sourcePath, other.id, ["other"]);
      }
      const sourceKind = legacyStorage ? "project" : "extension";
      const response = await app.request(`/v1/projects/${project.id}/skills/query`);
      expect(response.status).toBe(200);
      const first = await response.json();
      expect(first.items).toHaveLength(50);
      expect(
        first.items.every(
          (item: { projectId: string; sourceKind: string }) =>
            item.projectId === project.id && item.sourceKind === sourceKind,
        ),
      ).toBe(true);
      const last = await (
        await app.request(`/v1/projects/${project.id}/skills/query?cursor=${first.nextCursor}`)
      ).json();
      expect(last.items).toHaveLength(2);
      expect(last.nextCursor).toBeNull();
      expect(new Set([...first.items, ...last.items].map((item) => item.id)).size).toBe(52);
      expect([...first.items, ...last.items].map((item) => item.name).sort()).toEqual([...names].sort());
      const legacy = await (await app.request(`/v1/projects/${project.id}/skills`)).json();
      expect(legacy).toHaveLength(52);
      expect(legacy[0].projectId).toBe(legacy[0].project_id);
      const skill = await (await app.request(`/v1/projects/${project.id}/skills/${legacy[0].name}`)).json();
      expect(skill.projectId).toBe(project.id);
      expect(skill.installedAgents).toEqual(skill.installed_agents);
    } finally {
      await close();
    }
  },
);
