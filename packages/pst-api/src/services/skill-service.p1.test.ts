import { describe, expect, mock, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventBus } from "../features/sync/event-bus";
import { testWithProjectFixture } from "../test-utils/test-project-home";
import { createSkillService } from "./skill-service";

const emptyRuntime = {
  artifactMounts: [],
  cli: [],
  commandPaletteResources: [],
  commands: [],
  diagnostics: [],
  extensions: [],
  fileIconThemes: [],
  harnesses: [],
  hooks: [],
  keybindings: [],
  middlewares: [],
  modes: [],
  pages: [],
  navigationItems: [],
  navigationTrees: [],
  placements: [],
  privateHandlers: [],
  resourceHierarchyProviders: [],
  resourceKinds: [],
  schedules: [],
  settings: [],
  settingsPanels: [],
  settingsSections: [],
  skills: [],
  statusBarItems: [],
  templateTypes: [],
  templates: [],
  themes: [],
  translations: [],
  views: [],
  viewMenus: [],
  workspaceTypes: [],
  activityItems: [],
};

const writeExtensionWithSkill = (root: string, importCountPath: string, apiVersion: string) => {
  mkdirSync(join(root, "skill"), { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "skill-extension",
      version: "1.0.0",
      displayName: "Skill Extension",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${apiVersion}` },
    }),
  );
  writeFileSync(
    join(root, "extension.ts"),
    `const countPath = ${JSON.stringify(importCountPath)};
const currentCount = Number(await Bun.file(countPath).text().catch(() => "0"));
await Bun.write(countPath, String(currentCount + 1));

export default {
  skills: [
    {
      id: "review_code",
      ref: { kind: "skill", id: "review_code" },
      title: "Review code",
      description: "Review code changes",
      source: { kind: "package-asset", path: "./skill", baseUrl: import.meta.url },
    },
  ],
};`,
  );
  writeFileSync(join(root, "skill", "SKILL.md"), "Review code changes\n");
};

const fakeExtensionDeps = {
  extensionRuntimeCatalog: { get: mock(async () => ({ enabledSources: [], runtime: emptyRuntime })) },
  extensionSkillPreferencesDBService: { list: mock(async () => []) },
} as unknown as Pick<
  Parameters<typeof createSkillService>[0],
  "extensionRuntimeCatalog" | "extensionSkillPreferencesDBService"
>;

const testSkill = testWithProjectFixture(async ({ deps }, tempRoot) => {
  const extensionRoot = join(tempRoot, "skill-extension");
  const importCountPath = join(tempRoot, "imports.txt");
  writeExtensionWithSkill(extensionRoot, importCountPath, deps.extensionApiMode.apiVersion);
  const { projectService, extensionService, extensionRuntimeCatalog: catalog, skillService: service } = deps;
  const project = await projectService.create({ name: "Runtime Project" });
  await extensionService.enableInstalledSourceForProject({
    projectId: project.id,
    installName: "skill-extension",
    extensionId: "pstdio.skill-extension",
    name: "skill-extension",
    displayName: "Skill Extension",
    sourceKind: "local_path",
    sourcePath: extensionRoot,
    manifest: {},
  });

  return { catalog, importCountPath, project, service };
});

describe("SkillService", () => {
  test("list hydrates file content via fileService", async () => {
    const root = mkdtempSync(join(tmpdir(), "skill-content-"));
    const storagePath = join(root, "content");
    writeFileSync(storagePath, "Review this code");
    const list = mock(async () => [
      {
        id: "sk1",
        project_id: "p1",
        name: "test-skill",
        description: "",
        files: [{ path: "SKILL.md", file_id: "f1" }],
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
        deleted_at: null,
      },
    ]);
    const service = createSkillService({
      eventBus: new EventBus(),
      ...fakeExtensionDeps,
      skillsDBService: { list } as unknown as Parameters<typeof createSkillService>[0]["skillsDBService"],
      fileService: { get: async () => ({ storage_path: storagePath }) } as unknown as Parameters<
        typeof createSkillService
      >[0]["fileService"],
    });

    try {
      const result = await service.list("p1");

      expect(result).toHaveLength(1);
      expect(result[0]?.files[0]?.path).toBe("SKILL.md");
      expect(result[0]?.files[0]?.content).toBe("Review this code");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  testSkill(
    "list reads extension skills from the runtime snapshot without re-importing",
    async ({ catalog, importCountPath, project, service }) => {
      expect(await service.list(project.id)).toHaveLength(1);
      expect(await service.list(project.id)).toHaveLength(1);
      expect(await Bun.file(importCountPath).text()).toBe("1");
      expect((await catalog.get(project.id)).runtime.diagnostics).toEqual([]);
    },
  );

  testSkill(
    "concurrent list reads share one module import per source",
    async ({ catalog, importCountPath, project, service }) => {
      const [first, second, third] = await Promise.all([
        service.list(project.id),
        service.list(project.id),
        service.list(project.id),
      ]);
      expect(first).toHaveLength(1);
      expect(second).toHaveLength(1);
      expect(third).toHaveLength(1);
      expect(await Bun.file(importCountPath).text()).toBe("1");
      expect((await catalog.get(project.id)).runtime.diagnostics).toEqual([]);
    },
  );
});
