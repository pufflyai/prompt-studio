import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonicalExtensionId, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { createMemoryDocumentStore, type StorageOwner } from "pstdio-sync";
import { createDocumentStorage } from "pstdio-sync/records";
import { createProjectWork } from "../../services/project-work";
import { createTestExtensionProcessOwners } from "../../test-utils/create-test-extension-process-owners";
import { createTestLocalAccount } from "../../test-utils/create-test-local-account";
import { createInvocationAuthority } from "../invocation-authority/authority";
import { makeWorkspace } from "../workspaces/workspace-provider.test-fixture";
import type { ExtensionsRouteDeps } from "./deps";
import type { ExtensionStorageIndexService } from "./extension-storage-indexes";
import { createProjectExtensionRuntimeCatalog } from "./project-extension-runtime-catalog";

export const createWorkspaceContextFixture = async (identity = { name: "context", publisher: "example" }) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "workspace-context-")));
  await writeFile(
    join(root, "package.json"),
    JSON.stringify({
      ...identity,
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
    }),
  );
  await writeFile(
    join(root, "extension.ts"),
    `const provision = async (ctx, event) => {
      const cwd = (await ctx.process.run({
        command: [${JSON.stringify(process.execPath)}, "-e", "console.log(process.cwd())"],
      })).stdout.trim();
      await ctx.storage.set("provision-cwd", cwd);
      await ctx.workspaceFiles.writeText("provisioned.txt", cwd);
      await ctx.storage.set("provision-target", {
        cwd, event, workingText: await ctx.workspaceFiles.readText("notes.txt"),
        projectText: await ctx.projectFiles.readText("notes.txt"),
        defaultRoot: (await ctx.workspaces.getDefault()).root_path,
      });
    };
    export default {
    commands: [{ id: "inspect", ref: { kind: "command", id: "inspect" }, title: "Inspect",
      async run(ctx) {
        return { workspaceId: ctx.workspaceId ?? null, repoPath: ctx.repo?.path ?? null,
          text: ctx.workspaceFiles ? await ctx.workspaceFiles.readText("notes.txt") : null };
      } }],
    hooks: [{ id: "inspect", ref: { kind: "hook", id: "inspect" },
      event: { extensionId: "pstdio", kind: "event", id: "session.started" },
      async run(ctx, event) { await ctx.storage.set("delivered", {
        event, workspaceId: ctx.workspaceId ?? null,
        text: ctx.workspaceFiles ? await ctx.workspaceFiles.readText("notes.txt") : null,
      }); } },
      { id: "provision", ref: { kind: "hook", id: "provision" },
        event: { extensionId: "pstdio", kind: "event", id: "workspace.provision" },
        run: provision,
      },
      { id: "ready", ref: { kind: "hook", id: "ready" },
        event: { extensionId: "pstdio", kind: "event", id: "workspace.ready" },
        run: provision,
      }],
  };`,
  );
  await writeFile(join(root, "notes.txt"), "selected folder");
  const workspace = makeWorkspace({
    provider_id: "pstdio.root",
    execution_kind: "local",
    is_default: true,
    root_path: root,
    provider_params_json: {},
    provider_ref_json: null,
    provider_capabilities_json: {
      files: "write",
      diff: false,
      merge: false,
      rebase: false,
      delete: false,
    },
  });
  const values = new Map<string, unknown>();
  const stores = new Map<string, ReturnType<typeof createMemoryDocumentStore>>();
  const source = {
    instance: { id: "instance" },
    installedSource: {
      id: "source",
      extension_id: canonicalExtensionId(`${identity.publisher}.${identity.name}`),
      source_kind: "local_path",
      source_path: root,
      status: "loaded",
    },
  };
  const repos = [{ id: "repo-1", path: root }];
  const open = async ({ owner }: { owner: StorageOwner }) => {
    const key = JSON.stringify([owner.workbenchId, owner.extensionId]);
    let store = stores.get(key);
    if (!store) {
      store = createMemoryDocumentStore();
      stores.set(key, store);
    }
    return createDocumentStorage({ owner, store });
  };
  const installIndexes: ExtensionStorageIndexService["installIndexes"] = async (owners, validate) => {
    for (const { owner, definitions } of owners) await (await open({ owner })).records.defineIndexes(definitions);
    validate?.();
  };
  const deps = {
    invocationAuthority: createInvocationAuthority("test-device"),
    extensionApiMode: legacyExtensionApi,
    accountService: createTestLocalAccount(),
    workspaceService: { get: async () => workspace, getDefault: async () => workspace, list: async () => [workspace] },
    projectService: {
      work: createProjectWork(),
      get: async () => ({ id: "project-1", name: "Project", shorthand: "P" }),
    },
    extensionService: { listEnabledSourcesForProject: async (_projectId: string) => [source] },
    extensionStorageService: {
      open,
      installIndexes,
      getKv: async () => null,
      setKv: async (input: { key: string; value_json: unknown }) => {
        values.set(input.key, input.value_json);
      },
    },
    eventBus: { emit: () => {} },
  };
  const extensionProcessOwners = createTestExtensionProcessOwners((projectId) =>
    deps.extensionService.listEnabledSourcesForProject(projectId),
  );
  return {
    root,
    workspace,
    values,
    repos,
    source,
    deps: {
      ...deps,
      extensionProcessOwners,
      extensionRuntimeCatalog: createProjectExtensionRuntimeCatalog(deps as never),
    } as unknown as ExtensionsRouteDeps,
    cleanup: async () => {
      await extensionProcessOwners.dispose();
      await deps.accountService.close();
      await rm(root, { recursive: true, force: true });
    },
  };
};
