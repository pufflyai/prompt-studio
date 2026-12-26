import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { writeProvisionHarnessExtension } from "../../../test-utils/write-provision-harness-extension";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";
import { provisionProjectWorkspaces } from "../../workspaces/provision-coordinator";
import { enableSkillSource } from "./skill-source.fixture";

describeProjectApp("skill catalog", (setup) => {
  let handle: EndpointApp;
  let tempRoot: string;
  let projectId: string;

  const writeSkillExtension = (root: string) => {
    const sourcePath = join(root, "skill-extension");
    const skillRoot = join(sourcePath, "skills", "catalog-skill");
    mkdirSync(join(skillRoot, "references"), { recursive: true });
    writeFileSync(
      join(sourcePath, "package.json"),
      JSON.stringify({
        name: "test-skill-catalog",
        version: "1.0.0",
        displayName: "Test Skill Catalog",
        publisher: "pstdio",
        main: "./extension.ts",
        engines: { pstdio: `^${handle.deps.extensionApiMode.apiVersion}` },
      }),
    );
    writeFileSync(join(skillRoot, "SKILL.md"), "# Catalog Skill\n", "utf8");
    writeFileSync(join(skillRoot, "references", "notes.md"), "# Notes\n", "utf8");
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `const asset = (path: string) => ({ kind: "package-asset" as const, path, baseUrl: import.meta.url });

export default {
  skills: [
    {
      id: "catalogSkill",
      ref: { kind: "skill", id: "catalogSkill" },
      title: "Catalog Skill",
      description: "Skill from an extension.",
      source: asset("./skills/catalog-skill"),
    },
  ],
};
`,
      "utf8",
    );
    return sourcePath;
  };

  setup(
    async (host, root) => {
      handle = host;
      tempRoot = root;
      const res = await handle.app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(folderProjectInput({ name: "Test Project" })),
      });
      const project = await res.json();
      projectId = project.id;
      const sourcePath = writeSkillExtension(tempRoot);
      await enableSkillSource(handle, projectId, sourcePath, "skill-extension");

      // Enable harness extensions whose workspace.provision hooks sync skills into each agent dir,
      // so install-status assertions observe the provisioned files.
      const claudeHarnessPath = writeProvisionHarnessExtension(
        tempRoot,
        {
          installName: "provision-harness-claude",
          localId: "claude-code",
          skillsDir: ".claude/skills",
        },
        handle.deps.extensionApiMode,
      );
      await enableSkillSource(handle, projectId, claudeHarnessPath, "provision-harness-claude");

      const codexHarnessPath = writeProvisionHarnessExtension(
        tempRoot,
        {
          installName: "provision-harness-codex",
          localId: "codex",
          skillsDir: ".agents/skills",
        },
        handle.deps.extensionApiMode,
      );
      await enableSkillSource(handle, projectId, codexHarnessPath, "provision-harness-codex");
    },
    () => ({
      harnessRegistry: createTestHarnessRegistry([
        createTestHarnessRecord("claude-code"),
        createTestHarnessRecord("codex"),
      ]),
    }),
  );
  describe("GET /v1/projects/:id/skills/query", () => {
    test("lists extension-backed skills for a project", async () => {
      const res = await handle.app.request(`/v1/projects/${projectId}/skills/query`);
      expect(res.status).toBe(200);

      const body = (await res.json()).items;
      expect(body).toContainEqual(
        expect.objectContaining({
          name: "catalog-skill",
          source_kind: "extension",
          title: "Catalog Skill",
        }),
      );
    });
  });

  describe("GET /v1/projects/:id/skills/:name", () => {
    test("returns skill metadata and content fields", async () => {
      const res = await handle.app.request(`/v1/projects/${projectId}/skills/catalog-skill`);
      expect(res.status).toBe(200);

      const body = await res.json();
      expect(body.name).toBe("catalog-skill");
      expect(body.files.map((file: { path: string }) => file.path).sort()).toEqual(["SKILL.md", "references/notes.md"]);
      expect(body.installed_agents).toEqual([]);
      expect(body.agent_installations).toEqual([]);
    });

    test("returns 404 for missing skill", async () => {
      const res = await handle.app.request(`/v1/projects/${projectId}/skills/nonexistent`);
      expect(res.status).toBe(404);
    });

    test("returns agent IDs where the skill is installed locally", async () => {
      await provisionProjectWorkspaces(handle.deps, projectId);

      const res = await handle.app.request(`/v1/projects/${projectId}/skills/catalog-skill`);
      expect(res.status).toBe(200);

      const body = await res.json();
      expect(body.installed_agents).toContain(testHarnessId("claude-code"));
    });
  });
});
