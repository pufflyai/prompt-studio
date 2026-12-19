import { afterEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultLocalWorkspaceCapabilities } from "pstdio-db";
import { createTestCommandEnvironment } from "../../../test-utils/create-test-command-environment";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { makeWorkspace } from "../../workspaces/workspace-provider.test-fixture";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "project-workspace-context-"));
  roots.push(root);
  const home = {
    ...makeWorkspace(),
    id: "home",
    provider_id: "pstdio.root",
    is_default: true,
    execution_kind: "local" as "local" | "remote",
    root_path: root,
    provider_capabilities_json: { ...defaultLocalWorkspaceCapabilities },
  };
  const selected = {
    ...makeWorkspace(),
    id: "selected",
    provider_id: "pstdio.worktree",
    execution_kind: "local" as "local" | "remote",
    root_path: join(root, "selected"),
    provider_capabilities_json: { ...defaultLocalWorkspaceCapabilities },
  };
  const workspaces = [home, selected];
  const env = createTestCommandEnvironment(
    {
      localDevice: { deviceId: "device-1", deviceName: "Laptop" },
      workspaceService: {
        getDefault: async () => home,
        get: async (id: string) => workspaces.find((workspace) => workspace.id === id) ?? null,
        getByShorthand: async (_projectId: string, shorthand: string) =>
          workspaces.find((workspace) => workspace.id === shorthand) ?? null,
        list: async () => workspaces,
      },
      extensionRuntimeCatalog: {
        get: async () => ({
          runtime: {
            workspaceTypes: [
              {
                id: "example.cloud",
                provider: { label: "Cloud", params: { region: { type: "text", required: true } } },
              },
            ],
          },
        }),
      },
    } as never,
    [
      {
        instance: { id: "instance" },
        installedSource: { extension_id: "example.tools", source_path: root },
      },
    ] as never,
    {
      extensionId: "example.tools",
      name: "tools",
      projectId: "project-1",
      project: { id: "project-1", name: "Project", shorthand: "P" },
      workspaceId: selected.id,
      workspaceDir: selected.root_path!,
    },
  );
  return { env, root, home, selected };
};

test("project files use the default workspace while working files use the selected workspace", async () => {
  const { env, root, selected } = await fixture();
  await env.projectFiles!.writeText("notes.md", "home");
  await env.workspaceFiles!.writeText("notes.md", "selected");
  expect(await readFile(join(root, "notes.md"), "utf8")).toBe("home");
  expect(await readFile(join(selected.root_path!, "notes.md"), "utf8")).toBe("selected");
});

test("project file mounts recheck capabilities and never fall back from remote to a repository", async () => {
  const { env, root, home } = await fixture();
  await writeFile(join(root, "notes.md"), "home");
  expect(await env.projectFiles!.readText("notes.md")).toBe("home");
  home.provider_capabilities_json.files = "read";
  await expectRejection(env.projectFiles!.writeText("notes.md", "changed")).toThrow("write");
  home.execution_kind = "remote";
  await expectRejection(env.projectFiles!.readText("notes.md")).toThrow("local");
  expect(await readFile(join(root, "notes.md"), "utf8")).toBe("home");
});

test("workspace identity is available offline and exposes only the executing device", async () => {
  const { env } = await fixture();
  expect(await env.workspaces.getDevice()).toEqual({ deviceId: "device-1", deviceName: "Laptop" });
});

test("provider discovery includes declared remote parameters without requiring a Git source", async () => {
  const { env } = await fixture();
  expect(await env.workspaces.listProviders()).toEqual([
    {
      id: "example.cloud",
      label: "Cloud",
      params: { region: { type: "text", required: true } },
      description: expect.any(String),
    },
  ]);
});
