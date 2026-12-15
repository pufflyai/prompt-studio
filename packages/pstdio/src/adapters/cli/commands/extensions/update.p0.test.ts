import { afterEach, describe, expect, mock, test } from "bun:test";
import type { ProjectExtensionInstance, UpgradeProjectExtensionResponse } from "@pstdio/sdk/api";
import { PstdioApiError } from "@pstdio/sdk/client";
import { extensionUpgradeNeedsReviewCode } from "pstdio-api-contracts/extension-host";
import type { Arguments } from "yargs";
import { createHandler, type ExtensionsUpdateArgs } from "./update";

const argv = (args: Partial<ExtensionsUpdateArgs> = {}) =>
  ({ _: [], $0: "pstdio", ...args }) as Arguments<ExtensionsUpdateArgs>;

const extension = (
  installName: string,
  overrides: Partial<ProjectExtensionInstance> = {},
): ProjectExtensionInstance => ({
  id: `${installName}-instance`,
  projectId: "project-1",
  extensionId: `pstdio.${installName}`,
  installedExtensionId: `${installName}-source`,
  installName,
  name: installName,
  displayName: installName,
  version: "1.0.0",
  sourcePath: `/repo/.pstdio/extensions/${installName}`,
  scope: "repo",
  status: "loaded",
  enabled: true,
  config: {},
  canUpgrade: true,
  updateAvailable: false,
  ...overrides,
});

const makeDeps = (extensions: ProjectExtensionInstance[]) => {
  const logs: string[] = [];
  const upgradeProjectExtension = mock(
    async (_projectId: string, instanceId: string): Promise<UpgradeProjectExtensionResponse> => ({
      changed: true,
      extension: extensions.find((candidate) => candidate.id === instanceId)!,
    }),
  );
  return {
    deps: {
      cwd: () => "/repo",
      listProjectExtensions: mock(async () => ({ extensions, marketplace: [] })),
      log: (message: string) => logs.push(message),
      resolveProjectId: () => ({ projectId: "project-1", root: "/repo", workspaceId: undefined }),
      upgradeProjectExtension,
    },
    logs,
    upgradeProjectExtension,
  };
};

describe("extensions update", () => {
  test("reports unavailable PSX discovery instead of declaring copies up to date", async () => {
    const { deps, logs } = makeDeps([]);
    const run = createHandler({
      ...deps,
      listProjectExtensions: async () => ({
        extensions: [],
        marketplace: [],
        marketplaceError: "Check registry settings",
      }),
    });
    await expect(run(argv())).rejects.toThrow("Check registry settings");
    expect(logs).toEqual([]);
  });
  test("asks the host to upgrade a named extension instance", async () => {
    const planner = extension("pstdio-planner");
    const { deps, logs, upgradeProjectExtension } = makeDeps([planner]);

    await createHandler(deps)(argv({ name: "pstdio-planner" }));

    expect(deps.listProjectExtensions).toHaveBeenCalledWith("project-1");
    expect(upgradeProjectExtension).toHaveBeenCalledWith("project-1", planner.id);
    expect(logs).toEqual(["Updated pstdio-planner to 1.0.0."]);
  });

  test("fills the host's upgrade slots and starts a waiting extension as soon as a slot opens", async () => {
    const targets = ["first", "second", "third"].map((name) => extension(name));
    const { deps, upgradeProjectExtension } = makeDeps(targets);
    const gates = targets.map(() => Promise.withResolvers<void>());
    const thirdStarted = Promise.withResolvers<void>();
    upgradeProjectExtension.mockImplementation(async (_project, id) => {
      const index = targets.findIndex((target) => target.id === id);
      if (index === 2) thirdStarted.resolve();
      await gates[index]!.promise;
      return { changed: true, extension: targets[index]! };
    });
    const run = createHandler({
      ...deps,
      listProjectExtensions: async () => ({ extensions: targets, marketplace: [], upgradeConcurrency: 2 }),
    })(argv());
    try {
      await Bun.sleep(0);
      expect(upgradeProjectExtension).toHaveBeenCalledTimes(2);
      gates[1]!.resolve();
      await thirdStarted.promise;
      expect(upgradeProjectExtension).toHaveBeenCalledTimes(3);
    } finally {
      for (const gate of gates) gate.resolve();
      await run;
    }
  });

  test("uses the host candidate list for repo-scoped and disabled extensions", async () => {
    const repoExtension = extension("repo-tools", {
      enabled: false,
      status: "disabled",
      sourcePath: "/another-repo/.pstdio/extensions/repo-tools",
    });
    const localExtension = extension("local-tools", {
      canUpgrade: false,
      scope: "global",
      sourcePath: "/home/user/.pstdio/extensions/local-tools",
    });
    const { deps, upgradeProjectExtension } = makeDeps([repoExtension, localExtension]);

    await createHandler(deps)(argv());

    expect(upgradeProjectExtension).toHaveBeenCalledTimes(1);
    expect(upgradeProjectExtension).toHaveBeenCalledWith("project-1", repoExtension.id);
  });

  test("updates every matching repo copy for a named install", async () => {
    const first = extension("repo-tools", { id: "repo-tools-a" });
    const second = extension("repo-tools", { id: "repo-tools-b" });
    const { deps, upgradeProjectExtension } = makeDeps([first, second]);

    await createHandler(deps)(argv({ name: "repo-tools" }));

    expect(upgradeProjectExtension).toHaveBeenCalledTimes(2);
    expect(upgradeProjectExtension).toHaveBeenNthCalledWith(1, "project-1", first.id);
    expect(upgradeProjectExtension).toHaveBeenNthCalledWith(2, "project-1", second.id);
  });

  test("does not replace a source when the host offers no upgrade", async () => {
    const localExtension = extension("pstdio-planner", { canUpgrade: false });
    const { deps, logs, upgradeProjectExtension } = makeDeps([localExtension]);

    await createHandler(deps)(argv({ name: "pstdio-planner" }));

    expect(upgradeProjectExtension).not.toHaveBeenCalled();
    expect(logs).toEqual(['No host-managed update is available for "pstdio-planner".']);
  });

  test("fails clearly when the named extension is not attached to the project", async () => {
    const { deps, upgradeProjectExtension } = makeDeps([]);

    await expect(createHandler(deps)(argv({ name: "missing" }))).rejects.toThrow(
      'Extension "missing" is not installed in project project-1.',
    );

    expect(upgradeProjectExtension).not.toHaveBeenCalled();
  });

  test("continues after one host upgrade fails", async () => {
    const first = extension("first");
    const second = extension("second");
    const { deps, logs, upgradeProjectExtension } = makeDeps([first, second]);
    upgradeProjectExtension.mockImplementation(async (_projectId, instanceId) => {
      if (instanceId === first.id) throw new Error("download failed");
      return { changed: true, extension: second };
    });

    await createHandler(deps)(argv());

    expect(upgradeProjectExtension).toHaveBeenCalledTimes(2);
    expect(logs).toContain("ERROR: first: download failed");
    expect(logs).toContain("Updated second to 1.0.0.");
    expect(process.exitCode).toBe(1);
  });

  test("updates the eligible PSX copy alongside pinned Git and local copies with published alternatives", async () => {
    const git = extension("pinned", {
      canUpgrade: false,
      hasPublishedAlternative: true,
      gitSource: { url: "https://github.com/acme/tool", path: ".", commit: "a".repeat(40) },
    });
    const local = extension("local", { canUpgrade: false, hasPublishedAlternative: true });
    const psx = extension("managed", { extensionId: git.extensionId, enabled: false, scope: "global" });
    const { deps, upgradeProjectExtension } = makeDeps([git, psx, local]);
    await createHandler(deps)(argv());
    expect(upgradeProjectExtension).toHaveBeenCalledTimes(1);
    expect(upgradeProjectExtension).toHaveBeenCalledWith("project-1", psx.id);
  });

  test("reports preserved local files and continues upgrading other extensions", async () => {
    const edited = extension("edited");
    const clean = extension("clean");
    const { deps, logs, upgradeProjectExtension } = makeDeps([edited, clean]);
    upgradeProjectExtension.mockImplementation(async (_project, instanceId) => {
      if (instanceId === edited.id)
        throw new PstdioApiError("Local edits need review.", 409, extensionUpgradeNeedsReviewCode);
      return { changed: true, extension: clean };
    });

    await createHandler(deps)(argv());

    expect(upgradeProjectExtension).toHaveBeenCalledTimes(2);
    expect(upgradeProjectExtension).toHaveBeenCalledWith("project-1", edited.id);
    expect(upgradeProjectExtension).toHaveBeenCalledWith("project-1", clean.id);
    expect(logs).toEqual(["LOCAL FILES KEPT: edited: Local edits need review.", "Updated clean to 1.0.0."]);
    expect(process.exitCode).toBe(1);
  });

  test("does not call the host when no project can be resolved", async () => {
    const { deps } = makeDeps([]);
    deps.resolveProjectId = () => {
      throw new Error("No project specified");
    };

    await expect(createHandler(deps)(argv())).rejects.toThrow("No project specified");

    expect(deps.listProjectExtensions).not.toHaveBeenCalled();
  });

  afterEach(() => {
    process.exitCode = 0;
  });
});

test.each([
  "pstdio-notes",
  "pstdio.pstdio-notes",
  "notes",
  "pstdio.notes",
])("updates the canonical first-party instance selected by %s", async (name) => {
  const notes = extension("notes");
  const { deps, upgradeProjectExtension } = makeDeps([notes]);
  await createHandler(deps)(argv({ name }));
  expect(upgradeProjectExtension).toHaveBeenCalledWith("project-1", notes.id);
});

test("an explicit custom install name wins over a first-party legacy selector", async () => {
  const custom = extension("pstdio-notes", { extensionId: "acme.notes" });
  const { deps, upgradeProjectExtension } = makeDeps([extension("notes"), custom]);
  await createHandler(deps)(argv({ name: "pstdio-notes" }));
  expect(upgradeProjectExtension).toHaveBeenCalledTimes(1);
  expect(upgradeProjectExtension).toHaveBeenCalledWith("project-1", custom.id);
});

test("an explicit custom install named like a qualified canonical ID wins alone", async () => {
  const custom = extension("pstdio.notes", { extensionId: "acme.tools" });
  const { deps, upgradeProjectExtension } = makeDeps([extension("notes"), custom]);
  await createHandler(deps)(argv({ name: "pstdio.notes" }));
  expect(upgradeProjectExtension).toHaveBeenCalledTimes(1);
  expect(upgradeProjectExtension).toHaveBeenCalledWith("project-1", custom.id);
});
