import { afterEach, describe, expect, mock, test } from "bun:test";
import { resolve } from "node:path";
import { PstdioApiError } from "@pstdio/sdk/client";
import { createHandler } from "./add";

const source = {
  metadata: { id: "test.tool", name: "tool", displayName: "Tool", version: "1.0.0" },
  targetPath: "/host/extensions/tool",
  check: {
    extensionsRoot: "/host/extensions",
    extensions: [],
    commands: [],
    errorCount: 0,
    warningCount: 0,
    diagnostics: [],
    hostCompatibility: { status: "verified" },
  },
};
const url = "https://github.com/acme/tools";
const commit = "a".repeat(40);
const candidate = {
  path: ".",
  id: "test.tool",
  version: "1.0.0",
  displayName: "Tool",
  scope: "user" as const,
  enginesPstdio: "^0.5.0",
};
const target = { id: candidate.id, scope: candidate.scope, project: "Project", host: "Host", installName: "tool" };
const existing = {
  id: candidate.id,
  version: "0.1.0",
  source: "Previous copy",
  localEdits: "unknown" as const,
  affectedProjects: ["Other"],
  otherAffectedProjectCount: 2,
  expectedTarget: "b".repeat(64),
};
const makeDeps = () => ({
  cwd: () => "/client/project",
  findProjectRoot: () => "/client/project",
  readConfig: () => ({ project_id: "project" }),
  ensureApi: mock(async () => undefined),
  install: mock(async () => ({ source, extension: {} }) as never),
  inspectGitHub: mock(async () => ({ url, commit, candidates: [candidate] })),
  inspectInstallTarget: mock(async () => target),
  upload: mock(async () => {
    const upload = new FormData();
    upload.set("folderName", "tool");
    upload.set(
      "files",
      new File([JSON.stringify({ name: "tool", publisher: "test", version: "1.0.0" })], "package.json"),
    );
    return { upload };
  }),
  log: mock((_message: string) => {}),
});
afterEach(() => {
  process.exitCode = 0;
});
describe("extensions add from PSX", () => {
  test("sends catalog options to the host and prints its installed path", async () => {
    const deps = makeDeps();
    await createHandler(deps)({
      source: "test.tool",
      name: "custom",
      force: true,
      "expected-target": existing.expectedTarget,
      "skip-install": true,
    } as never);
    expect(deps.install).toHaveBeenCalledWith("project", {
      source: { kind: "catalog", name: "test.tool" },
      installName: "custom",
      expectedId: candidate.id,
      expectedTarget: existing.expectedTarget,
      force: true,
      skipInstall: true,
    });
    expect(deps.log.mock.calls[0]?.[0]).toContain("/host/extensions/tool");
  });
  test("shows the PSX host’s actual scope and destination for an unapproved switch", async () => {
    const deps = makeDeps();
    const details = { ...target, scope: "repo", existing: { ...existing, switchOnly: true } };
    deps.install.mockRejectedValueOnce(new PstdioApiError("Review switch", 409, "extension_target_changed", details));
    await createHandler(deps)({ source: candidate.id, force: true } as never);
    expect(deps.inspectInstallTarget).not.toHaveBeenCalled();
    expect(deps.install).toHaveBeenCalledWith("project", expect.objectContaining({ expectedId: candidate.id }));
    const review = deps.log.mock.calls.flat().join(" ");
    for (const text of ["repo", "Previous copy", "Other", `--force --expected-target ${existing.expectedTarget}`])
      expect(review).toContain(text);
    expect(process.exitCode).toBe(1);
  });
  test("explains PSX and branch migration before contacting a host", async () => {
    const deps = makeDeps();
    await expect(createHandler(deps)({ source: "tool" } as never)).rejects.toThrow("publisher.name");
    await expect(createHandler(deps)({ source: "tool", branch: "main" } as never)).rejects.toThrow("--path");
    expect(deps.ensureApi).not.toHaveBeenCalled();
  });
});
describe("extensions add", () => {
  test("rejects malformed or ambiguous GitHub input before sending it", async () => {
    const deps = makeDeps();
    for (const input of [
      { source: "https://token@github.com/acme/tools" },
      { source: url, branch: "main", tag: "v1" },
      { source: url, commit: "abc" },
      { source: url, path: "../other" },
    ])
      await expect(createHandler(deps)(input as never)).rejects.toThrow();
    expect(deps.ensureApi).not.toHaveBeenCalled();
  });
  test("previews a moving branch without trusting it in automation", async () => {
    const deps = makeDeps();
    await expect(createHandler(deps)({ source: url, branch: "main", "trust-source": true } as never)).rejects.toThrow(
      "--commit",
    );
    expect(deps.inspectGitHub).toHaveBeenCalledWith("project", { url, ref: { kind: "branch", value: "main" } });
    expect(deps.log.mock.calls.flat().join(" ")).toContain(commit);
    expect(deps.install).not.toHaveBeenCalled();
  });
  test("installs the selected GitHub path at exactly the approved revision", async () => {
    const deps = makeDeps();
    await createHandler(deps)({
      source: `${url}.git/`,
      commit,
      path: ".",
      "trust-source": true,
      "skip-install": true,
    } as never);
    expect(deps.install).toHaveBeenCalledWith(
      "project",
      expect.objectContaining({
        source: { kind: "github", url, commit, path: ".", expectedId: "test.tool", trustSource: true },
        skipInstall: true,
      }),
    );
  });
  test("lists every candidate, requires a choice and never installs incompatible results", async () => {
    const deps = {
      ...makeDeps(),
      inspectGitHub: async () => ({
        url,
        commit,
        candidates: [candidate, { ...candidate, path: "nested", incompatibleReason: "Old API" }],
      }),
    };
    const args = { source: url, commit, "trust-source": true } as never;
    await expect(createHandler(deps)(args)).rejects.toThrow("--path");
    expect(deps.log.mock.calls.flat().join(" ")).toContain("nested");
    await expect(createHandler({ ...deps, ask: async () => "2" })(args)).rejects.toThrow("Old API");
    expect(deps.install).not.toHaveBeenCalled();
  });
  test("the accepted selection uses its reviewed path and SHA when installing a branch", async () => {
    const answers = ["2", "yes"];
    const deps = {
      ...makeDeps(),
      ask: async () => answers.shift() ?? null,
      inspectGitHub: async () => ({ url, commit, candidates: [candidate, { ...candidate, path: "nested" }] }),
    };
    await createHandler(deps)({ source: url, branch: "develop", name: "custom" } as never);
    expect(deps.install).toHaveBeenCalledWith(
      "project",
      expect.objectContaining({
        installName: "custom",
        source: { kind: "github", url, commit, path: "nested", expectedId: "test.tool", trustSource: true },
      }),
    );
  });
  test("refuses a stale replacement and submits the reviewed upload unchanged", async () => {
    const deps = { ...makeDeps(), inspectInstallTarget: async () => ({ ...target, existing }) };
    const { upload } = await deps.upload();
    deps.upload.mockResolvedValue({ upload });
    const args = { source: "./tool", force: true };
    await expect(createHandler(deps)({ ...args, "expected-target": "a".repeat(64) } as never)).rejects.toThrow(
      "changed",
    );
    expect(deps.install).not.toHaveBeenCalled();
    await createHandler(deps)({ ...args, "expected-target": existing.expectedTarget } as never);

    expect(upload.get("expectedTarget")).toBe(existing.expectedTarget);
    expect(upload.get("expectedId")).toBe(candidate.id);
    expect(upload.get("expectedScope")).toBe(candidate.scope);
    expect(upload.get("force")).toBe("true");
  });
  test("cancels the selected tag before running code", async () => {
    const deps = { ...makeDeps(), ask: async () => "n" };
    await expect(createHandler(deps)({ source: url, tag: "v1" } as never)).rejects.toThrow(/cancel/i);
    expect(deps.install).not.toHaveBeenCalled();
  });
  test("binds a GitHub replacement to the reviewed target even with force", async () => {
    const deps = { ...makeDeps(), inspectInstallTarget: async () => ({ ...target, existing }) };
    const args = { source: url, commit, "trust-source": true, force: true };
    await expect(createHandler(deps)(args as never)).rejects.toThrow(existing.expectedTarget);
    const review = deps.log.mock.calls.flat().join(" ");
    for (const text of ["Other", "unknown", "Previous copy"]) expect(review).toContain(text);
    expect(deps.install).not.toHaveBeenCalled();
    await createHandler(deps)({ ...args, "expected-target": existing.expectedTarget } as never);
    expect(deps.install).toHaveBeenCalledWith(
      "project",
      expect.objectContaining({ force: true, expectedTarget: existing.expectedTarget }),
    );
  });
  test("reviews switching away from a retained source without warning of lost edits", async () => {
    const ask = mock(async (_prompt: string) => "n");
    const deps = {
      ...makeDeps(),
      ask,
      inspectInstallTarget: async () => ({ ...target, existing: { ...existing, switchOnly: true } }),
    };
    await expect(
      createHandler(deps)({ source: url, commit, "trust-source": true, force: true } as never),
    ).rejects.toThrow(/cancel/i);
    const review = deps.log.mock.calls.flat().join(" ");
    expect(review).toContain(existing.source);
    expect(review).toMatch(/keep/i);
    expect(ask.mock.calls[0]?.[0]).toMatch(/switch/i);
    expect(deps.install).not.toHaveBeenCalled();
  });
  test("shows both the active copy and the different copy to replace", async () => {
    const deps = {
      ...makeDeps(),
      inspectInstallTarget: async () => ({ ...target, existing: { ...existing, activeSource: "Current folder" } }),
    };
    await expect(createHandler(deps)({ source: "./tool" } as never)).rejects.toThrow(existing.expectedTarget);
    const review = deps.log.mock.calls.flat().join(" ");
    expect(review).toContain("Current folder");
    expect(review).toContain(existing.source);
    expect(deps.install).not.toHaveBeenCalled();
  });
  test("binds project-folder installs to the selected source contents", async () => {
    const expectedSource = "c".repeat(64);
    const deps = {
      ...makeDeps(),
      inspectInstallTarget: async () => ({ ...target, expectedSource }),
      upload: async () => ({
        source: { kind: "project-folder" as const, path: "tool", development: undefined },
        installName: undefined,
        force: undefined,
        skipInstall: undefined,
      }),
    };
    await createHandler(deps)({ source: "./tool" } as never);
    expect(deps.install).toHaveBeenCalledWith("project", expect.objectContaining({ expectedSource }));
  });
  test("reviews linked folders on the host without uploading a copy", async () => {
    const expectedSource = "c".repeat(64);
    const deps = { ...makeDeps(), inspectInstallTarget: mock(async () => ({ ...target, expectedSource })) };
    await createHandler(deps)({ source: "./tool", link: true } as never);
    const path = resolve(deps.cwd(), "tool");
    expect(deps.inspectInstallTarget).toHaveBeenCalledWith("project", expect.objectContaining({ hostFolder: path }));
    expect(deps.upload).not.toHaveBeenCalled();
    expect(deps.install).toHaveBeenCalledWith(
      "project",
      expect.objectContaining({
        source: { kind: "host-folder", path, link: true },
        expectedSource,
        expectedId: "test.tool",
        expectedScope: "user",
      }),
    );
  });
  test("uploads local files instead of asking for the host project folder", async () => {
    const deps = makeDeps();
    await createHandler(deps)({ source: "./tool" } as never);
    expect(deps.upload).toHaveBeenCalledWith(
      "./tool",
      { installName: undefined, force: undefined, skipInstall: undefined },
      "project",
    );
    expect(deps.install).toHaveBeenCalledWith("project", { upload: expect.any(FormData) });
  });
  test("uploads the current and parent folder as local sources", async () => {
    const deps = makeDeps();
    await createHandler(deps)({ source: "." } as never);
    await createHandler(deps)({ source: ".." } as never);
    expect(deps.upload.mock.calls.map((call) => (call as unknown[])[0])).toEqual([".", ".."]);
  });
  test("asks for a linked project before installing", async () => {
    const deps = { ...makeDeps(), findProjectRoot: () => null };
    await expect(createHandler(deps)({ source: "test.tool" } as never)).rejects.toThrow("pst projects create");
    expect(deps.install).not.toHaveBeenCalled();
  });
  test("names the absolute source path to install from the project folder", async () => {
    const cwd = resolve("author/tool");
    const deps = { ...makeDeps(), cwd: () => cwd, findProjectRoot: () => null };
    await expect(createHandler(deps)({ source: "." } as never)).rejects.toThrow(`pst extensions add ${cwd}`);
    expect(deps.install).not.toHaveBeenCalled();
  });
  test("prints the host conflict and exits with code one", async () => {
    const deps = makeDeps();
    deps.install.mockRejectedValueOnce(new PstdioApiError("An extension is already installed at /host/tool.", 409));
    await createHandler(deps)({ source: "test.tool" } as never);
    expect(process.exitCode).toBe(1);
    expect(deps.log).toHaveBeenCalledWith("An extension is already installed at /host/tool.");
  });
});

test("folder uploads review the same short manifest scope as the host", async () => {
  const deps = makeDeps();
  const { upload } = await deps.upload();
  const manifest = { name: "tool", publisher: "test", engines: { pst: "^0.6.7" }, pst: { scope: "repo" } };
  const setManifest = (data: unknown) => upload.set("files", new File([JSON.stringify(data)], "package.json"));
  setManifest(manifest);
  deps.upload.mockResolvedValue({ upload });
  const args = { source: "./tool" } as never;
  await createHandler(deps)(args);
  expect(deps.inspectInstallTarget).toHaveBeenCalledWith("project", expect.objectContaining({ scope: "repo" }));
  setManifest({ ...manifest, pstdio: { scope: "user" } });
  await expect(createHandler(deps)(args)).rejects.toThrow("Conflicting");
  expect(deps.inspectInstallTarget).toHaveBeenCalledTimes(1);
});
