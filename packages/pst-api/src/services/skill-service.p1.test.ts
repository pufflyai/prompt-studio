import { describe, expect, mock, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import {
  createDb,
  createExtensionInstancesDBService,
  createExtensionSkillPreferencesDBService,
  createExtensionUserDataDBService,
  createFilesDBService,
  createInstalledExtensionSourcesDBService,
  createProjectsDBService,
  createSkillsDBService,
  createWorkspacesDBService,
} from "pstdio-db";
import { createFilesStorageService } from "pstdio-storage";
import { createProjectExtensionRuntimeCatalog } from "../features/extensions/project-extension-runtime-catalog";
import { EventBus } from "../features/sync/event-bus";
import { createExtensionService } from "./extension-service";
import { createFileService } from "./file-service";
import { createProjectService } from "./project-service";
import { createSkillService } from "./skill-service";
import { createSyncService } from "./sync-service";
import { createWorkspaceService } from "./workspace-service";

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

const writeExtensionWithSkill = (root: string, importCountPath: string) => {
  mkdirSync(join(root, "skill"), { recursive: true });
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({
      name: "skill-extension",
      version: "1.0.0",
      displayName: "Skill Extension",
      publisher: "pstdio",
      main: "./extension.ts",
      engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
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

  test("list reads extension skills from the runtime snapshot without re-importing", async () => {
    const { catalog, close, importCountPath, project, service, tempRoot } = await setupServiceWithExtension();
    try {
      expect(await service.list(project.id)).toHaveLength(1);
      expect(await service.list(project.id)).toHaveLength(1);
      expect(await Bun.file(importCountPath).text()).toBe("1");
      expect((await catalog.get(project.id)).runtime.diagnostics).toEqual([]);
    } finally {
      await close();
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  test("concurrent list reads share one module import per source", async () => {
    const { catalog, close, importCountPath, project, service, tempRoot } = await setupServiceWithExtension();
    try {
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
    } finally {
      await close();
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});

const setupServiceWithExtension = async () => {
  const { db, close } = await createDb({ path: ":memory:" });
  const tempRoot = mkdtempSync(join(tmpdir(), "skill-svc-runtime-"));
  const extensionRoot = join(tempRoot, "skill-extension");
  const importCountPath = join(tempRoot, "imports.txt");
  writeExtensionWithSkill(extensionRoot, importCountPath);

  const projectService = createProjectService({
    syncService: createSyncService({ db: db }),
    eventBus: new EventBus(),
    projectsDBService: createProjectsDBService(db),
  });
  const workspaceService = createWorkspaceService({
    eventBus: new EventBus(),
    workspacesDb: createWorkspacesDBService(db),
    sessionsDb: { get: async () => null },
  });
  const extensionService = createExtensionService({
    extensionInstancesService: createExtensionInstancesDBService(db),
    extensionUserDataService: createExtensionUserDataDBService(db),
    recovery: { exclusive: <T>(_projectId: string, run: () => Promise<T>) => run() },
    installedExtensionSourcesService: createInstalledExtensionSourcesDBService(db),
    projectService,
  });
  const catalog = createProjectExtensionRuntimeCatalog({
    extensionApiMode: legacyExtensionApi,
    extensionService,
    projectService,
    workspaceService,
  });
  const fileService = createFileService({
    eventBus: new EventBus(),
    filesDBService: createFilesDBService(db),
    filesStorageService: createFilesStorageService(join(tempRoot, "storage")),
  });
  const service = createSkillService({
    eventBus: new EventBus(),
    extensionRuntimeCatalog: catalog,
    extensionSkillPreferencesDBService: createExtensionSkillPreferencesDBService(db),
    fileService,
    skillsDBService: createSkillsDBService(db),
  });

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

  return { catalog, close, db, fileService, importCountPath, project, service, tempRoot };
};
