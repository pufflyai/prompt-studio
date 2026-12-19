import { afterEach, describe, expect, mock, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderWorkspaceCapabilities } from "pstdio-db";
import { artifactFilesFixture } from "../../../services/shared-files/artifact-files.fixture";
import { blobFilesFixture } from "../../../services/shared-files/blob-files.fixture";
import { createTestCommandEnvironment } from "../../../test-utils/create-test-command-environment";
import { createTestDocumentStorage } from "../../../test-utils/create-test-document-storage";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { createArtifactMountWriteLedger } from "../artifact-mount-watch/write-ledger";
import { createFilesApi } from "./files";
import { createSessionsApi } from "./sessions";

const tempRoots: string[] = [];
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

// Worktree creation validates its base against the project repository's branches.
const createGitRepo = () => {
  const repoPath = mkdtempSync(join(tmpdir(), "pstdio-extension-workspace-repo-"));
  tempRoots.push(repoPath);
  execFileSync("git", ["init", "--quiet", "--initial-branch=main"], { cwd: repoPath });
  writeFileSync(join(repoPath, "README.md"), "# Test\n");
  execFileSync("git", ["add", "README.md"], { cwd: repoPath });
  execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "--quiet", "-m", "Initial"],
    { cwd: repoPath },
  );
  return repoPath;
};

const makeEnabledSources = () => [
  {
    instance: {
      id: "instance-1",
      namespace: "lab",
    },
    installedSource: {
      id: "source-1",
      extension_id: "pstdio.extension-lab",
      source_path: "/tmp/extension-lab",
    },
  },
];

const projectContext = { id: "project-1", name: "Project One", shorthand: "PO" };

const makeStorageService = () => ({
  ...createTestDocumentStorage(),
  getKv: async () => null,
  setKv: async () => {},
  deleteKv: async () => {},
  getCollectionItem: async () => null,
  listCollection: async () => [],
  setCollectionItem: async () => {},
  deleteCollectionItem: async () => {},
});

const labSettings = [
  {
    id: "extension-lab.counter.step",
    key: "counter.step",
    extensionId: "pstdio.extension-lab",
    name: "extension-lab",
    sourcePath: "/tmp/extension-lab/extension.ts",
    contribution: { type: "number", scope: "project", default: 1 },
  },
  {
    id: "extension-lab.greeting.tone",
    key: "greeting.tone",
    extensionId: "pstdio.extension-lab",
    name: "extension-lab",
    sourcePath: "/tmp/extension-lab/extension.ts",
    contribution: { type: "string", scope: "global", enum: ["friendly", "formal"], default: "friendly" },
  },
] as const;

const makeSettingsService = () => {
  const values = new Map<string, unknown>();
  const keyOf = (input: { installedExtensionId: string; extensionInstanceId: string }, key: string) =>
    `${input.installedExtensionId}\0${input.extensionInstanceId}\0${key}`;

  return {
    async list(context: { installedExtensionId: string; extensionInstanceId: string }) {
      return labSettings.map((setting) => ({
        key: setting.key,
        value: values.get(keyOf(context, setting.key)) ?? setting.contribution.default,
      }));
    },
    async get(context: { installedExtensionId: string; extensionInstanceId: string }, key: string) {
      const setting = labSettings.find((candidate) => candidate.key === key);
      if (!setting) throw Object.assign(new Error("unknown"), { code: "extension_setting_unknown_key" });
      return { key, value: values.get(keyOf(context, key)) ?? setting.contribution.default };
    },
    async set(context: { installedExtensionId: string; extensionInstanceId: string }, key: string, value: unknown) {
      const setting = labSettings.find((candidate) => candidate.key === key);
      if (!setting) throw Object.assign(new Error("unknown"), { code: "extension_setting_unknown_key" });
      if (setting.contribution.type === "number" && typeof value !== "number") {
        throw Object.assign(new Error("invalid"), { code: "extension_setting_invalid" });
      }
      if (setting.contribution.type === "string" && typeof value !== "string") {
        throw Object.assign(new Error("invalid"), { code: "extension_setting_invalid" });
      }
      values.set(keyOf(context, key), value);
      return { key, value };
    },
    async delete(context: { installedExtensionId: string; extensionInstanceId: string }, key: string) {
      values.delete(keyOf(context, key));
    },
  };
};

describe("createCommandEnvironment host primitives", () => {
  test("separates read-only package files from allocated repo files", async () => {
    const sourcePath = mkdtempSync(join(tmpdir(), "pstdio-extension-files-"));
    const repoPath = mkdtempSync(join(tmpdir(), "pstdio-extension-repo-files-"));
    tempRoots.push(sourcePath);
    tempRoots.push(repoPath);
    writeFileSync(join(sourcePath, "guide.md"), "# Guide");
    const enabledSources = makeEnabledSources();
    enabledSources[0]!.installedSource.source_path = sourcePath;
    const env = createTestCommandEnvironment(
      {
        extensionStorageService: makeStorageService(),
        workspaceService: {
          setInitializing: async () => null,
          getDefault: async () => ({
            id: "home",
            project_id: "project-1",
            root_path: repoPath,
            execution_kind: "local",
            provider_id: "pstdio.root",
            provider_state: "ready",
            provider_capabilities_json: folderWorkspaceCapabilities,
          }),
        },
      } as never,
      enabledSources as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
      },
    );

    expect(await env.packageFiles.readText("guide.md")).toBe("# Guide");
    expect("writeText" in env.packageFiles).toBe(false);
    await env.extensionFiles?.writeText("cache/index.json", "{}");
    expect(
      readFileSync(join(repoPath, ".pstdio/extension-storage/pstdio.extension-lab/cache/index.json"), "utf8"),
    ).toBe("{}");
    expect(readFileSync(join(repoPath, ".pstdio/.gitignore"), "utf8")).toContain(
      "/extension-storage/pstdio.extension-lab/",
    );
    await expectRejection(env.extensionFiles!.readText("../secret.md")).toThrow("escapes");
  });

  test("lists the project workspaces from extension context helpers", async () => {
    const env = createTestCommandEnvironment(
      {
        extensionStorageService: makeStorageService(),
        personalHistoryService: { workspaces: async () => [] },
        workspaceService: {
          setInitializing: async () => null,
          list: async (projectId: string) => [
            { id: "ws-1", project_id: projectId, root_path: null },
            { id: "ws-2", project_id: projectId, root_path: null },
          ],
        },
      } as never,
      makeEnabledSources() as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
      },
    );

    expect(await env.workspaces.list()).toMatchObject([
      { id: "ws-1", project_id: "project-1", root_path: null },
      { id: "ws-2", project_id: "project-1", root_path: null },
    ]);
  });

  test("exposes project files through the default workspace", async () => {
    const root = mkdtempSync(join(tmpdir(), "pstdio-extension-repo-files-test-"));
    tempRoots.push(root);

    const env = createTestCommandEnvironment(
      {
        extensionStorageService: makeStorageService(),

        workspaceService: {
          setInitializing: async () => null,
          getDefault: async () => ({
            id: "home",
            project_id: "project-1",
            root_path: root,
            execution_kind: "local",
            provider_id: "pstdio.root",
            provider_state: "ready",
            provider_capabilities_json: folderWorkspaceCapabilities,
          }),
          list: async () => [],
        },
      } as never,
      makeEnabledSources() as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
      },
    );

    if (!env.projectFiles) throw new Error("expected projectFiles to be present");
    await env.projectFiles.writeText(".pstdio/extension-storage/pstdio-planner/tickets/PS-1/ticket.md", "# hi");

    expect(
      readFileSync(
        join(root, ".pstdio", "extension-storage", "pstdio-planner", "tickets", "PS-1", "ticket.md"),
        "utf8",
      ),
    ).toBe("# hi");
    expect(await env.projectFiles.readText(".pstdio/extension-storage/pstdio-planner/tickets/PS-1/ticket.md")).toBe(
      "# hi",
    );
    await expectRejection(env.projectFiles.writeText("../escape.md", "x")).toThrow(/escapes/);
  });

  test("separates default project files from selected workspace files", async () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "pstdio-extension-repo-root-"));
    const worktreeRoot = mkdtempSync(join(tmpdir(), "pstdio-extension-worktree-"));
    tempRoots.push(repoRoot, worktreeRoot);

    const env = createTestCommandEnvironment(
      {
        extensionStorageService: makeStorageService(),

        workspaceService: {
          setInitializing: async () => null,
          getDefault: async () => ({
            id: "home",
            project_id: "project-1",
            root_path: repoRoot,
            execution_kind: "local",
            provider_id: "pstdio.root",
            provider_state: "ready",
            provider_capabilities_json: folderWorkspaceCapabilities,
          }),
          get: async () => ({
            id: "ws-1",
            project_id: "project-1",
            root_path: worktreeRoot,
            execution_kind: "local",
            provider_state: "ready",
            provider_capabilities_json: folderWorkspaceCapabilities,
          }),
        },
      } as never,
      makeEnabledSources() as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
        workspaceDir: worktreeRoot,
        workspaceId: "ws-1",
      },
    );

    if (!env.projectFiles) throw new Error("expected projectFiles to be present");
    await env.projectFiles.writeText(".pstdio/extension-storage/pstdio-planner/tickets/PS-1/ticket.md", "# project");
    await env.workspaceFiles!.writeText(".pstdio/extension-storage/pstdio-planner/tickets/PS-1/ticket.md", "# wt");

    expect(
      readFileSync(
        join(worktreeRoot, ".pstdio", "extension-storage", "pstdio-planner", "tickets", "PS-1", "ticket.md"),
        "utf8",
      ),
    ).toBe("# wt");
    expect(
      readFileSync(
        join(repoRoot, ".pstdio", "extension-storage", "pstdio-planner", "tickets", "PS-1", "ticket.md"),
        "utf8",
      ),
    ).toBe("# project");
  });
});

describe("createCommandEnvironment storage scopes", () => {
  test("rejects storage scopes that are missing their required id", () => {
    const env = createTestCommandEnvironment(
      { extensionStorageService: makeStorageService() } as never,
      makeEnabledSources() as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
      },
    );

    expect(() => env.storage.scope({ type: "resource" } as never)).toThrow(
      "resource storage scope requires resource.id",
    );
    expect(() => env.storage.scope({ type: "custom" } as never)).toThrow("custom storage scope requires id");
  });
});

describe("createCommandEnvironment session scopes", () => {
  test("does not read or mutate sessions, workspaces, or repos from another project", async () => {
    const listByWorkspace = mock(async () => []);
    const updateSession = mock(async () => null);
    const foreignSession = {
      id: "session-foreign",
      project_id: "project-2",
      cwd: "/foreign",
      anchors_json: [],
    };
    const sessions = createSessionsApi(
      {
        personalHistoryService: {
          getSession: async () => null,
          getWorkspace: async () => null,
          getWorkspaceByShorthand: async () => null,
        },
        sessionService: {
          get: async () => foreignSession,
          list: async () => [],
          update: updateSession,
        },
        workspaceService: {
          setInitializing: async () => null,
          getDefault: async () => ({
            id: "home",
            project_id: "project-1",
            root_path: "/local",
            execution_kind: "local",
            provider_id: "pstdio.root",
            provider_state: "ready",
            provider_capabilities_json: folderWorkspaceCapabilities,
          }),
          get: async () => ({ id: "workspace-foreign", project_id: "project-2" }),
          getByShorthand: async () => null,
        },
        workspaceSessionService: { listByWorkspace },
      } as never,
      { project: projectContext, projectId: "project-1" },
    );

    expect(await sessions.get("session-foreign")).toBeNull();
    await expectRejection(sessions.query({ workspaceId: "workspace-foreign" })).toThrow(
      "Workspace not found: workspace-foreign",
    );
    await expectRejection(sessions.create({ title: "Forged", prompt: "x", workspaceId: "workspace-foreign" })).toThrow(
      "Workspace not found: workspace-foreign",
    );
    await expectRejection(
      sessions.create({ title: "Forged", prompt: "x", originalSessionId: "session-foreign" }),
    ).toThrow("Session not found: session-foreign");
    await expectRejection(sessions.followup({ sessionId: "session-foreign", prompt: "x" })).toThrow(
      "Session not found: session-foreign",
    );
    await expectRejection(sessions.addAnchors("session-foreign", [])).toThrow("Session not found: session-foreign");
    expect(listByWorkspace).not.toHaveBeenCalled();
    expect(updateSession).not.toHaveBeenCalled();
  });
});

describe("createCommandEnvironment file scopes", () => {
  test("does not read, overwrite, or delete a file from another project", async () => {
    const update = mock(async () => null);
    const remove = mock(async () => false);
    const files = createFilesApi(
      {
        fileService: {
          get: async () => ({ id: "file-foreign", project_id: "project-2", storage_path: "/foreign" }),
          update,
          remove,
        },
      } as never,
      "project-1",
    );

    await expectRejection(files.readText("file-foreign")).toThrow("File not found: file-foreign");
    await expectRejection(files.writeText("file-foreign", "changed")).toThrow("File not found: file-foreign");
    await expectRejection(files.delete("file-foreign")).toThrow("File not found: file-foreign");
    expect(update).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });
});

describe("createCommandEnvironment", () => {
  test("finds enabled sources by extension id when stored namespace is stale", () => {
    expect(() =>
      createTestCommandEnvironment(
        { extensionStorageService: makeStorageService() } as never,
        makeEnabledSources() as never,
        {
          extensionId: "pstdio.extension-lab",
          name: "extension-lab",
          project: projectContext,
          projectId: "project-1",
        },
      ),
    ).not.toThrow();
  });

  test("runs process commands that must succeed", async () => {
    const env = createTestCommandEnvironment(
      {
        extensionStorageService: makeStorageService(),
        workspaceService: {
          getDefault: async () => ({
            project_id: "project-1",
            root_path: process.cwd(),
            execution_kind: "local",
            provider_state: "ready",
          }),
        },
      } as never,
      makeEnabledSources() as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
      },
    );

    const result = await env.process.runOrThrow({
      command: ["bun", "-e", "console.log('ok')"],
    });

    expect(result.stdout.trim()).toBe("ok");
    await expectRejection(
      env.process.runOrThrow({
        command: ["bun", "-e", "console.error('nope'); process.exit(7)"],
      }),
    ).toThrow("nope");
  });

  test("mounts declared artifact roots under the default repo", async () => {
    const f = await artifactFilesFixture();
    cleanups.push(f.close);
    const root = mkdtempSync(join(tmpdir(), "pstdio-extension-artifact-mount-test-"));
    tempRoots.push(root);
    const repoPath = join(root, "repo");
    mkdirSync(repoPath, { recursive: true });

    const env = createTestCommandEnvironment(
      {
        artifactMountWrites: createArtifactMountWriteLedger(),
        ...f.deps,
        workspaceService: {
          setInitializing: async () => null,
          getDefault: async () => ({
            id: "home",
            project_id: f.owner.workbenchId,
            root_path: repoPath,
            execution_kind: "local",
            provider_id: "pstdio.root",
            provider_state: "ready",
            provider_capabilities_json: folderWorkspaceCapabilities,
          }),
        },
      } as never,
      makeEnabledSources() as never,
      {
        artifactMounts: [
          {
            id: "pstdio.extension-lab.reports",
            localId: "reports",
            extensionId: "pstdio.extension-lab",
            name: "extension-lab",
            sourcePath: "/tmp/extension-lab/extension.ts",
            relativePath: "reports",
            fullPath: ".pstdio/extension-storage/pstdio.extension-lab/reports",
            label: "Reports",
            watch: false,
            changedEventId: "artifact.changed:pstdio.extension-lab.artifact.reports",
          },
        ],
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: f.owner.workbenchId,
      },
    );

    const reports = env.artifacts.mount("reports");
    await reports.writeText("latest.md", "hello");

    expect(
      readFileSync(
        join(repoPath, ".pstdio", "extension-storage", "pstdio.extension-lab", "reports", "latest.md"),
        "utf8",
      ),
    ).toBe("hello");
    expect(() => env.artifacts.mount("missing")).toThrow("Artifact mount not found: missing");
  });
});

describe("createCommandEnvironment workspaces", () => {
  test("creates anchored workspaces from extension context helpers", async () => {
    const repoPath = createGitRepo();
    const created: unknown[] = [];
    const env = createTestCommandEnvironment(
      {
        extensionStorageService: makeStorageService(),
        workspaceProviderRuntime: {
          find: async () => ({
            context: {},
            provider: {
              create: async () => ({
                state: "ready",
                executionKind: "local",
                branch: "workspace/T-1_A1",
                providerRef: { version: 1, data: { directory: "/repo/.worktrees/T-1_A1" } },
                executionTarget: { kind: "local", rootPath: "/repo/.worktrees/T-1_A1" },
                capabilities: { files: "write", diff: true, merge: true, rebase: true, delete: true },
              }),
            },
          }),
        },
        workspaceService: {
          setInitializing: async () => null,
          getDefault: async () => ({
            id: "home",
            project_id: "project-1",
            root_path: repoPath,
            execution_kind: "local",
            provider_id: "pstdio.root",
            provider_state: "ready",
          }),
          create: async (input: unknown) => {
            created.push(input);
            return {
              workspace_shorthand: "T-1_A1",
              anchors_json: [],
              ...(input as object),
              id: (input as { id?: string }).id ?? "ws-1",
            };
          },
          updateProviderOperationProjection: async (id: string, input: { patch: unknown }) => ({
            id,
            workspace_shorthand: "T-1_A1",
            anchors_json: [],
            ...(input.patch as object),
          }),
        },
        eventBus: { emit: () => {} },
      } as never,
      makeEnabledSources() as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
      },
      {
        runWorkspaceProvisioning: async (_deps, input) => input.workspace,
      },
    );

    const workspace = await env.workspaces.create({
      shorthand_base: "T-1",
      provider_id: "pstdio.worktree",
      anchors: [{ type: "ticket", id: "ticket-1", label: "T-1", metadata: { shorthand: "T-1" } }],
    });

    expect(workspace).toMatchObject({ id: "ws-1" });
    expect(created).toEqual([
      expect.objectContaining({
        project_id: "project-1",
        shorthand_base: "T-1",
        provider_id: "pstdio.worktree",
        provider_operation_kind: "create",
        anchors: [{ type: "ticket", id: "ticket-1", label: "T-1", metadata: { shorthand: "T-1" } }],
      }),
    ]);
  });

  test("resolves workspaces by shorthand from extension context helpers", async () => {
    const env = createTestCommandEnvironment(
      {
        extensionStorageService: makeStorageService(),
        workspaceService: {
          setInitializing: async () => null,
          getByShorthand: async (projectId: string, shorthand: string) => ({
            id: "ws-1",
            project_id: projectId,
            workspace_shorthand: shorthand,
            root_path: null,
          }),
        },
      } as never,
      makeEnabledSources() as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
      },
    );

    expect(await env.workspaces.getByShorthand("PS-1_A1")).toMatchObject({
      id: "ws-1",
      project_id: "project-1",
      root_path: null,
      workspace_shorthand: "PS-1_A1",
    });
  });

  test("resolves a ref-less default workspace as a local execution target", async () => {
    const env = createTestCommandEnvironment(
      {
        extensionStorageService: makeStorageService(),

        workspaceService: {
          setInitializing: async () => null,
          getDefault: async () => ({
            id: "home",
            project_id: "project-1",
            root_path: "/repo",
            execution_kind: "local",
            provider_id: "pstdio.root",
            provider_state: "ready",
          }),
          get: async () => ({
            id: "default",
            project_id: "project-1",
            provider_id: "pstdio.root",
            provider_ref_json: null,
            provider_state: "ready",
            execution_kind: "local",
            root_path: "/repo",
            display_path: null,
            provider_capabilities_json: {
              files: "write",
              diff: false,
              merge: false,
              rebase: false,
              delete: false,
            },
            provider_error_json: null,
            is_default: true,
          }),
        },
      } as never,
      makeEnabledSources() as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
      },
    );

    expect(await env.workspaces.resolve("default")).toMatchObject({
      state: "ready",
      executionKind: "local",
      executionTarget: { kind: "local", rootPath: "/repo" },
    });
  });
});

describe("createCommandEnvironment project boundaries", () => {
  test("queues remote session follow-ups without a local cwd", async () => {
    const inserted: unknown[] = [];
    const session = {
      id: "session-1",
      project_id: "project-1",
      status: "in_progress",
      agent: "fake",
      agent_session_id: "agent-session-1",
      cwd: null,
      last_selected_model: null,
    };
    const env = createTestCommandEnvironment(
      {
        extensionStorageService: makeStorageService(),
        preferencesDBService: { get: async () => null },
        harnessRegistry: { get: async () => ({ listModels: async () => [], params: {} }) },
        sessionService: {
          get: async () => session,
          insertEntryForActive: async (input: unknown) => {
            inserted.push(input);
            return { queue_position: 1 };
          },
          store: { get: () => null },
        },
      } as never,
      makeEnabledSources() as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
      },
    );

    await env.sessions.followup({ sessionId: "session-1", prompt: "continue" });

    expect(inserted).toMatchObject([
      {
        id: "session-1",
        prompt: "continue",
        request_kind: "follow_up",
        question_response_json: null,
        model: null,
        params_json: {},
      },
    ]);
  });

  test("allocates a real free port", async () => {
    const env = createTestCommandEnvironment(
      { extensionStorageService: makeStorageService() } as never,
      makeEnabledSources() as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
      },
    );

    const port = await env.net.findFreePort();

    expect(port).toBeGreaterThan(0);
  });
});

describe("createCommandEnvironment storage files", () => {
  test("exposes shared extension blobs and scoped attachments through ordinary command APIs", async () => {
    const f = await blobFilesFixture();
    cleanups.push(f.close);
    const enabled = makeEnabledSources();
    enabled[0]!.instance.id = f.scope.extension_instance_id;
    enabled[0]!.installedSource.extension_id = f.owner.extensionId;
    const env = createTestCommandEnvironment(
      { ...f.deps, extensionFileService: f.service } as never,
      enabled as never,
      {
        extensionId: f.owner.extensionId,
        name: "example-documents",
        project: projectContext,
        projectId: f.owner.workbenchId,
      },
    );
    const projectFile = await env.storage.files.put({
      name: "notes.txt",
      data: Buffer.from("hello"),
      mimeType: "text/plain",
    });
    const attachments = env.storage.collection("tickets").attachments("ticket-1");
    const ticketFile = await attachments.put({ name: "screen.png", data: Buffer.from("image"), mimeType: "image/png" });
    expect(Buffer.from(await env.storage.files.getBytes(projectFile.id)).toString("utf8")).toBe("hello");
    expect(await env.storage.files.list()).toEqual([projectFile]);
    expect(await attachments.list()).toEqual([ticketFile]);
    expect(ticketFile.url).toContain(`/extensions/${f.owner.extensionId}/files/${ticketFile.id}/content`);
    expect(attachments.urlFor(ticketFile.id)).toBe(ticketFile.url);
    await attachments.delete(ticketFile.id);
    expect(await attachments.list()).toEqual([]);
  });
});

describe("createCommandEnvironment settings", () => {
  test("settings use declared defaults and reject unknown keys", async () => {
    const env = createTestCommandEnvironment(
      {
        extensionSettingsService: makeSettingsService(),
        extensionStorageService: makeStorageService(),
      } as never,
      makeEnabledSources() as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
        settings: labSettings as never,
      },
    );

    expect(await env.settings.get("counter.step")).toBe(1);
    await expectRejection(env.settings.get("missing")).toMatchObject({ code: "extension_setting_unknown_key" });
    await expectRejection(env.settings.set("counter.step", "large")).toMatchObject({
      code: "extension_setting_invalid",
    });
  });

  test("settings are independent from private extension storage", async () => {
    const storageService = (() => {
      const values = new Map<string, unknown>();
      return {
        ...makeStorageService(),
        getKv: async (_scope: unknown, key: string) => ({ value_json: values.get(key) }),
        setKv: async (input: { key: string; value_json: unknown }) => {
          values.set(input.key, input.value_json);
        },
      };
    })();
    const env = createTestCommandEnvironment(
      {
        extensionSettingsService: makeSettingsService(),
        extensionStorageService: storageService,
      } as never,
      makeEnabledSources() as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
        settings: labSettings as never,
      },
    );

    await env.storage.set("counter.step", 99);

    expect(await env.settings.get("counter.step")).toBe(1);
  });
});

describe("createCommandEnvironment workspaces worktree mode", () => {
  test("provisions extension-created worktrees so harness hooks sync before sessions spawn", async () => {
    const repoPath = createGitRepo();
    const provisioned: { projectId: string; workspace: { id: string }; repoPath: string }[] = [];

    const env = createTestCommandEnvironment(
      {
        extensionStorageService: makeStorageService(),
        workspaceProviderRuntime: {
          find: async () => ({
            context: {},
            provider: {
              create: async () => ({
                state: "ready",
                executionKind: "local",
                branch: "workspace/T-1_A1",
                providerRef: { version: 1, data: { directory: "/repo/.worktrees/T-1_A1" } },
                executionTarget: { kind: "local", rootPath: "/repo/.worktrees/T-1_A1" },
                capabilities: { files: "write", diff: true, merge: true, rebase: true, delete: true },
              }),
            },
          }),
        },
        workspaceService: {
          setInitializing: async () => null,
          getDefault: async () => ({
            id: "home",
            project_id: "project-1",
            root_path: repoPath,
            execution_kind: "local",
            provider_id: "pstdio.root",
            provider_state: "ready",
          }),
          create: async (input: unknown) => ({
            workspace_shorthand: "T-1_A1",
            anchors_json: [],
            ...(input as object),
            id: (input as { id?: string }).id ?? "ws-1",
          }),
          updateProviderOperationProjection: async (id: string, input: { patch: unknown }) => ({
            id,
            workspace_shorthand: "T-1_A1",
            anchors_json: [],
            ...(input.patch as object),
          }),
        },
        eventBus: { emit: () => {} },
      } as never,
      makeEnabledSources() as never,
      {
        extensionId: "pstdio.extension-lab",
        name: "extension-lab",
        project: projectContext,
        projectId: "project-1",
      },
      {
        runWorkspaceProvisioning: async (_deps, input) => {
          provisioned.push(input as never);
          return input.workspace;
        },
      },
    );

    await env.workspaces.create({
      provider_id: "pstdio.worktree",
      shorthand_base: "T-1",
      anchors: [{ type: "ticket", id: "ticket-1", label: "T-1", metadata: { shorthand: "T-1" } }],
    });

    expect(provisioned).toHaveLength(1);
    expect(provisioned[0]!.projectId).toBe("project-1");
    expect(provisioned[0]!.repoPath).toBe(repoPath);
    expect(provisioned[0]!.workspace).toMatchObject({
      id: "ws-1",
      branch: "workspace/T-1_A1",
      root_path: "/repo/.worktrees/T-1_A1",
    });
  });
});
