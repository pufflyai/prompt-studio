import { expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { extensionSourceGit } from "pstdio-scripts/testing";
import { createTestApp } from "../../../test-utils/create-test-app";
import { folderProjectInput } from "../../../test-utils/folder-project-input";

const url = "https://github.com/acme/extension-fixture";
const id = "acme.tool";
const path = "tools/sample";

// Keep Git's remote validation, shallow fetch, filtering and object transfer. Redirect
// only the actual network commands to the test upload-pack on this machine.
const localTransport = (repo: string) => {
  const original = Bun.spawn;
  const redirect = `url.${pathToFileURL(repo).href}.insteadOf=${url}`;
  return spyOn(Bun, "spawn").mockImplementation(((cmd: unknown, ...rest: unknown[]) => {
    if (Array.isArray(cmd) && cmd.includes("fetch") && cmd.includes("origin"))
      cmd = [cmd[0], "-c", "protocol.file.allow=always", "-c", redirect, ...cmd.slice(1)];
    return Reflect.apply(original, Bun, [cmd, ...rest]);
  }) as typeof Bun.spawn);
};

const repository = (root: string) => {
  const repo = join(root, "repo");
  const source = join(repo, path);
  mkdirSync(source, { recursive: true });
  const git = (...args: string[]) =>
    extensionSourceGit(repo, ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]);
  git("init", "-b", "main");
  git("config", "uploadpack.allowFilter", "true");
  git("config", "uploadpack.allowAnySHA1InWant", "true");
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      publisher: "acme",
      name: "tool",
      version: "1.0.0",
      main: "./entry.ts",
      engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
    }),
  );
  const commit = (entry: string) => {
    writeFileSync(join(source, "entry.ts"), entry);
    git("add", ".");
    git("commit", "--no-gpg-sign", "-m", "fixture");
    return git("rev-parse", "HEAD");
  };
  const reviewed = commit(`export default {commands:[{
    id:"read",ref:{kind:"command",id:"read"},title:"Read",run(){return "reviewed"}
  }]};`);
  return { repo, reviewed, commit };
};

test("GitHub installs the reviewed revision after the branch moves and preserves it across failure and restart", async () => {
  const root = mkdtempSync(join(tmpdir(), "github-install-"));
  const previous = {
    PSTDIO_HOME: process.env.PSTDIO_HOME,
    PSTDIO_DEFAULT_EXTENSIONS: process.env.PSTDIO_DEFAULT_EXTENSIONS,
  };
  const options = { databasePath: join(root, "database"), storageRoot: join(root, "storage") };
  let handle: Awaited<ReturnType<typeof createTestApp>> | undefined;
  let transport: ReturnType<typeof localTransport> | undefined;
  try {
    process.env.PSTDIO_HOME = join(root, "home");
    process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
    const fixture = repository(root);
    transport = localTransport(fixture.repo);
    handle = await createTestApp(options);
    const post = async (route: string, body: unknown, status = 200) => {
      const response = await handle!.app.request(route, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      expect(response.status, JSON.stringify(result)).toBe(status);
      return result;
    };
    const project = await post("/v1/projects", folderProjectInput({ name: "Pinned tool" }), 201);
    const base = `/v1/projects/${project.id}/extensions`;
    const inspect = () => post(`${base}/inspect-github`, { url, ref: { kind: "branch", value: "main" } });
    const preview = await inspect();
    expect(preview).toMatchObject({ url, commit: fixture.reviewed, candidates: [{ id, path }] });
    const moved = fixture.commit("export default {invalidContribution:true};");
    const gitSource = { url, commit: preview.commit, path };
    const source = { ...gitSource, kind: "github", expectedId: id, trustSource: true };
    const installed = await post(`${base}/install`, { source }, 201);
    expect(installed.extension).toMatchObject({ enabled: true, gitSource, extensionId: id });
    const run = async () => {
      const result = await post(`${base}/commands/${id}.command.read/execute`, { params: {} });
      expect(result.outcome).toMatchObject({ ok: true, value: "reviewed" });
    };
    await run();
    expect((await inspect()).commit).toBe(moved);
    const github = { url, commit: moved, path };
    const target = await post(`${base}/install-target`, { id, scope: "user", installName: id, github });
    const failure = await post(
      `${base}/install`,
      {
        source: { ...source, commit: moved },
        force: true,
        expectedTarget: target.existing.expectedTarget,
      },
      422,
    );
    expect(failure.error).toContain("invalidContribution");
    const pkg = join(fixture.repo, path, "package.json");
    await Bun.write(
      pkg,
      JSON.stringify({ ...(await Bun.file(pkg).json()), dependencies: { missing: "file:./missing" } }),
    );
    const broken = fixture.commit("export default {};");
    const replacement = await post(`${base}/install-target`, {
      id,
      scope: "user",
      installName: id,
      github: { ...github, commit: broken },
    });
    const invalid = await post(
      `${base}/install`,
      {
        source: { ...source, commit: broken },
        force: true,
        expectedTarget: replacement.existing.expectedTarget,
      },
      422,
    );
    expect(invalid).toMatchObject({
      code: "extension_invalid",
      error: expect.stringContaining("Dependency install failed"),
    });
    await run();
    await handle.close();
    handle = undefined;
    handle = await createTestApp(options);
    const inventory = await (await handle.app.request(base)).json();
    expect(inventory.extensions).toContainEqual(
      expect.objectContaining({ gitSource, enabled: true, canUpgrade: false }),
    );
    await run();
  } finally {
    transport?.mockRestore();
    await handle?.close();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);
