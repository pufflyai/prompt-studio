import { describe, expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expectRejection } from "../../test-utils/expect-rejection";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { testProjectHome } from "../../test-utils/test-project-home";
import type { EndpointApp as AppHandle } from "../../test-utils/test-with-app";
import { writeProvisionHarnessExtension } from "../../test-utils/write-provision-harness-extension";
import { createTestHarnessRecord, createTestHarnessRegistry, testHarnessId } from "../harnesses/test-harness-registry";
import { enableSkillSource, seedRecordSkills, writeRecordSkillSource } from "../skills/endpoints/skill-source.fixture";
import { provisionProjectWorkspaces } from "../workspaces/provision-coordinator";

const CLAUDE_CODE_ID = testHarnessId("claude-code");

const writeCatalogExtension = (root: string, handle: AppHandle) => {
  const sourcePath = join(root, "catalog-extension");
  mkdirSync(join(sourcePath, "templates"), { recursive: true });
  mkdirSync(join(sourcePath, "skills", "lab-skill", "notes"), { recursive: true });
  writeFileSync(
    join(sourcePath, "package.json"),
    JSON.stringify({
      name: "test-catalog",
      version: "0.1.0",
      displayName: "Test Catalog",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${handle.deps.extensionApiMode.apiVersion}` },
    }),
  );
  writeFileSync(join(sourcePath, "templates", "lab-ticket.md"), "# Lab Ticket\n", "utf8");
  writeFileSync(join(sourcePath, "skills", "lab-skill", "SKILL.md"), "# Lab Skill\n", "utf8");
  writeFileSync(join(sourcePath, "skills", "lab-skill", "notes", "example.md"), "example\n", "utf8");
  writeFileSync(join(root, "outside.md"), "# Outside\n", "utf8");
  writeFileSync(
    join(sourcePath, "extension.ts"),
    `const asset = (path: string) => ({ kind: "package-asset" as const, path, baseUrl: import.meta.url });

export default {
  templates: [
    {
      id: "catalogTicket",
      ref: { kind: "template", id: "catalogTicket" },
      title: "Catalog Ticket",
      type: "ticket",
      source: asset("./templates/lab-ticket.md"),
    },
  ],
  skills: [
    {
      id: "catalogSkill",
      ref: { kind: "skill", id: "catalogSkill" },
      title: "Catalog Skill",
      description: "Skill from an extension directory.",
      source: asset("./skills/lab-skill"),
    },
  ],
};
`,
    "utf8",
  );
  return sourcePath;
};

// Enable a harness extension whose workspace.provision hook syncs skills into .claude/skills.
const enableProvisionHarness = (handle: AppHandle, projectId: string, root: string) =>
  enableSkillSource(
    handle,
    projectId,
    writeProvisionHarnessExtension(
      root,
      {
        installName: `provision-harness-${projectId}`,
        localId: "claude-code",
        skillsDir: ".claude/skills",
      },
      handle.deps.extensionApiMode,
    ),
    `provision-harness-${projectId}`,
  );

const createProject = async (handle: AppHandle, name: string) => {
  const res = await handle.app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(folderProjectInput({ name })),
  });
  expect(res.status).toBe(201);
  return res.json() as Promise<{ id: string }>;
};

const testCatalog = (name: string, run: (handle: AppHandle, tempRoot: string) => Promise<void>, installed = true) =>
  testProjectHome(name, async ({ open, root }) => {
    const harness = createTestHarnessRecord("claude-code", installed ? { availability: "INSTALLED" } : undefined);
    const handle = await open({ harnessRegistry: createTestHarnessRegistry([harness]) });
    try {
      await handle.startupSettled;
      await run(handle, root);
    } finally {
      await handle.close();
    }
  });
const addProjectSkills = async (handle: AppHandle, projectId: string, root: string) => {
  const rows = [
    { name: "healthy", description: "Available project skill", content: "# Healthy\n" },
    { name: "catalog-skill", description: "Shadowed project skill", content: "# Shadowed\n" },
  ];
  const { skillService } = handle.deps;
  if (skillService.storage === "legacy") {
    for (const { name, description, content } of rows)
      await skillService.create({
        project_id: projectId,
        name,
        description,
        files: [{ path: "SKILL.md", content, encoding: "utf8" }],
      });
    return;
  }
  const sourcePath = await writeRecordSkillSource(root, handle);
  await seedRecordSkills(handle, sourcePath, projectId, rows);
};

const queryNames = async (handle: AppHandle, projectId: string, limit?: number) => {
  const names: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await handle.deps.skillService.query(projectId, { limit, cursor });
    names.push(...page.items.map((skill) => skill.name));
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return names.sort();
};

describe("extension-backed skill catalog", () => {
  testCatalog(
    "lists extension-backed skills and installs directory skills into registered repos",
    async (handle, tempRoot) => {
      const project = await createProject(handle, "Skill Catalog Project");
      const sourcePath = writeCatalogExtension(tempRoot, handle);
      await enableSkillSource(handle, project.id, sourcePath, "catalog");
      await enableProvisionHarness(handle, project.id, tempRoot);

      const listRes = await handle.app.request(`/v1/projects/${project.id}/skills/query`);
      expect(listRes.status).toBe(200);
      const skills = (await listRes.json()).items;
      expect(skills.find((skill: { name: string }) => skill.name === "catalog-skill")).toMatchObject({
        source_kind: "extension",
        extension_id: "pstdio.test-catalog",
        key: "catalogSkill",
        title: "Catalog Skill",
        enabled: true,
      });

      const getRes = await handle.app.request(`/v1/projects/${project.id}/skills/catalog-skill`);
      expect(getRes.status).toBe(200);
      const skill = await getRes.json();
      expect(skill.files.map((file: { path: string }) => file.path).sort()).toEqual(["SKILL.md", "notes/example.md"]);

      const disableRes = await handle.app.request(`/v1/projects/${project.id}/skills/catalog-skill`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      expect(disableRes.status).toBe(200);

      const disabledListRes = await handle.app.request(`/v1/projects/${project.id}/skills/query`);
      const disabledSkills = (await disabledListRes.json()).items;
      expect(disabledSkills.some((entry: { name: string }) => entry.name === "catalog-skill")).toBe(false);

      const enableRes = await handle.app.request(`/v1/projects/${project.id}/skills/catalog-skill`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: true }),
      });
      expect(enableRes.status).toBe(200);

      await handle.app.request("/v1/agents", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ agent_id: CLAUDE_CODE_ID }),
      });

      const repoPath = (await handle.deps.workspaceService.getDefault(project.id))!.root_path!;
      await provisionProjectWorkspaces(handle.deps, project.id);
      expect(readFileSync(join(repoPath, ".claude", "skills", "catalog-skill", "SKILL.md"), "utf8")).toBe(
        "# Lab Skill\n",
      );
      expect(existsSync(join(repoPath, ".claude", "skills", "catalog-skill", "notes", "example.md"))).toBe(true);
    },
  );

  testCatalog(
    "keeps workspaces and healthy skills usable when a skill asset disappears and returns",
    async (handle, tempRoot) => {
      const project = await createProject(handle, "Missing Skill Project");
      const sourcePath = writeCatalogExtension(tempRoot, handle);
      await enableSkillSource(handle, project.id, sourcePath, "catalog");
      await enableProvisionHarness(handle, project.id, tempRoot);
      await addProjectSkills(handle, project.id, tempRoot);
      const workspace = (await handle.deps.workspaceService.getDefault(project.id))!;
      expect(await queryNames(handle, project.id, 1)).toEqual(["catalog-skill", "healthy"]);
      const skillDirectory = join(sourcePath, "skills", "lab-skill");
      await provisionProjectWorkspaces(handle.deps, project.id);
      const installedSkill = join(workspace.root_path!, ".claude/skills/catalog-skill");
      writeFileSync(join(installedSkill, "notes/example.md"), "My edited copy\n");
      rmSync(skillDirectory, { recursive: true });

      const list = await handle.app.request(`/v1/projects/${project.id}/skills/query`);
      expect(list.status).toBe(200);
      expect((await list.json()).items.map((skill: { name: string }) => skill.name)).toEqual(["healthy"]);
      expect(await queryNames(handle, project.id)).toEqual(["healthy"]);
      expect(await queryNames(handle, project.id, 1)).toEqual(["healthy"]);
      expect(await handle.deps.skillService.getByName(project.id, "healthy")).toMatchObject({ name: "healthy" });
      await expectRejection(handle.deps.skillService.getByName(project.id, "catalog-skill")).toThrow(
        "Package asset is missing",
      );

      await provisionProjectWorkspaces(handle.deps, project.id);
      expect(await handle.deps.workspaceService.get(workspace.id)).toMatchObject({
        initializing: false,
        setup_error: null,
      });
      expect(readFileSync(join(workspace.root_path!, ".claude/skills/healthy/SKILL.md"), "utf8")).toBe("# Healthy\n");
      expect(existsSync(join(installedSkill, "SKILL.md"))).toBe(false);
      expect(readFileSync(join(installedSkill, "notes/example.md"), "utf8")).toBe("My edited copy\n");
      const opened = await handle.app.request(`/v1/projects/${project.id}/open`, { method: "POST" });
      expect(opened.status).toBe(200);

      mkdirSync(skillDirectory, { recursive: true });
      writeFileSync(join(skillDirectory, "SKILL.md"), "# Restored\n");
      await provisionProjectWorkspaces(handle.deps, project.id);
      expect(readFileSync(join(workspace.root_path!, ".claude/skills/catalog-skill/SKILL.md"), "utf8")).toBe(
        "# Restored\n",
      );
      expect(await queryNames(handle, project.id)).toEqual(["catalog-skill", "healthy"]);
      expect(readFileSync(join(installedSkill, "notes/example.md"), "utf8")).toBe("My edited copy\n");
      const catalog = handle.deps.skillService;
      await catalog.setPreference(project.id, "catalog-skill", { enabled: false });
      expect((await catalog.getByName(project.id, "catalog-skill"))?.description).toBe("Shadowed project skill");
      expect(await queryNames(handle, project.id, 1)).toEqual(["catalog-skill", "healthy"]);
      await catalog.setPreference(project.id, "catalog-skill", { enabled: true });
      expect((await catalog.getByName(project.id, "catalog-skill"))?.extension_id).toBe("pstdio.test-catalog");
      expect(await queryNames(handle, project.id, 1)).toEqual(["catalog-skill", "healthy"]);
    },
  );

  testCatalog(
    "installs extension catalog skills to repos for available harnesses",
    async (handle, tempRoot) => {
      const project = await createProject(handle, "Agent Setup Project");
      const sourcePath = writeCatalogExtension(tempRoot, handle);
      await enableSkillSource(handle, project.id, sourcePath, "catalog");
      await enableProvisionHarness(handle, project.id, tempRoot);

      const repoPath = (await handle.deps.workspaceService.getDefault(project.id))!.root_path!;
      await provisionProjectWorkspaces(handle.deps, project.id);
      expect(readFileSync(join(repoPath, ".claude", "skills", "catalog-skill", "SKILL.md"), "utf8")).toBe(
        "# Lab Skill\n",
      );
    },
    false,
  );
});
