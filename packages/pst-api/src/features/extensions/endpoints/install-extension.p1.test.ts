import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { legacyExtensionApi } from "pst-api-contracts/extension-host";
import { drainLogWrites, resolveDefaultLogPath } from "pst-logging";

import { installFixture } from "./install-extension.fixture";

const fixture = installFixture();
const { createProject, packageJson, extensionFiles, addFolder } = fixture;
test("installed checks resolve cross-root lanes once and respect repository overrides", async () => {
  const project = await createProject("Cross-root lanes");
  const user = join(fixture.tempRoot, "pstdio-home/extensions/board");
  const repo = join(project.repoPath, ".pstdio/extensions/tracks");
  const shadowed = join(fixture.tempRoot, "pstdio-home/extensions/tracks");
  const manifest = JSON.parse(packageJson("board"));
  delete manifest.pstdio;
  try {
    await Bun.write(join(user, "package.json"), JSON.stringify(manifest));
    await Bun.write(
      join(user, "extension.ts"),
      `export default {
        views:[{id:"tickets",ref:{kind:"view",id:"tickets"},title:"Tickets",body:{kind:"kanban",query:async()=>({rows:[]})}}]
      }`,
    );
    await Bun.write(join(repo, "package.json"), packageJson("tracks"));
    await Bun.write(
      join(repo, "extension.ts"),
      `export default {
        commands:[{id:"lookup",title:"Lookup",ref:{kind:"command",id:"lookup"},readOnly:true,run:async()=>({rows:[],nextCursor:null})}],
        boardLanes:[{target:{extensionId:"test.board",kind:"view",id:"tickets"},query:{kind:"command",id:"lookup"}}]
      }`,
    );
    const path = `/v1/projects/${project.id}/extensions/diagnostics`;
    await Bun.write(join(shadowed, "package.json"), JSON.stringify({ ...manifest, name: "tracks" }));
    await Bun.write(join(shadowed, "extension.ts"), Bun.file(join(repo, "extension.ts")));
    const both = await (await fixture.handle.app.request(path)).json();
    expect(both.roots[0].check.boardLanes ?? []).toHaveLength(0);
    expect(both.roots[1].check.boardLanes).toMatchObject([{ viewId: "test.board.view.tickets" }]);
    expect(both.roots[1].check.errorCount).toBe(0);
    const scoped = await (await fixture.handle.app.request(`${path}?scope=repo`)).json();
    expect(scoped.roots).toHaveLength(1);
    expect(scoped.roots[0].check.errorCount).toBe(0);
  } finally {
    rmSync(user, { recursive: true, force: true });
    rmSync(shadowed, { recursive: true, force: true });
  }
});

test("user diagnostics never enumerate the unrequested project root", async () => {
  const project = await createProject("Scoped checks");
  rmSync(join(project.repoPath, ".pstdio/extensions"), { recursive: true, force: true });
  await Bun.write(join(project.repoPath, ".pstdio/extensions"), "not a directory");
  const response = await fixture.handle.app.request(`/v1/projects/${project.id}/extensions/diagnostics?scope=user`);
  expect(response.status).toBe(200);
  expect((await response.json()).roots.map((root: { scope: string }) => root.scope)).toEqual(["user"]);
});

describe("POST /v1/projects/:projectId/extensions/install", () => {
  test("copies the folder into the project's extensions folder and enables it", async () => {
    const project = await createProject("Drop Project");

    const response = await addFolder(project.id, "dropped-extension", extensionFiles("dropped-extension"));

    expect(response.status).toBe(201);
    const target = join(project.repoPath, ".pstdio", "extensions", "dropped-extension");
    const body = await response.json();
    expect(body.extension).toMatchObject({
      displayName: "Dropped Extension",
      enabled: true,
      installName: "dropped-extension",
      scope: "repo",
      sourcePath: target,
      status: "loaded",
    });
    expect(readFileSync(join(target, "src", "title.ts"), "utf8")).toBe('export const title = "Dropped";\n');

    const list = await (await fixture.handle.app.request(`/v1/projects/${project.id}/extensions`)).json();
    expect(list.extensions.map((extension: { id: string }) => extension.id)).toContain(body.extension.id);
  });

  test("rejects file paths that leave the extension folder", async () => {
    const project = await createProject("Drop Traversal Project");
    const extensionsRoot = join(project.repoPath, ".pstdio", "extensions");

    for (const path of ["../escaped.ts", "src/../../escaped.ts", "/escaped.ts", "..\\escaped.ts", "C:/escaped.ts"]) {
      const response = await addFolder(project.id, "traversal", { ...extensionFiles("traversal"), [path]: "x" });

      expect(response.status).toBe(400);
      expect(existsSync(join(extensionsRoot, "traversal"))).toBe(false);
      expect(existsSync(join(extensionsRoot, "escaped.ts"))).toBe(false);
    }
  });

  test("rejects a folder without a package.json", async () => {
    const project = await createProject("Drop Missing Manifest Project");
    const { "package.json": _manifest, ...files } = extensionFiles("no-manifest");

    const response = await addFolder(project.id, "no-manifest", files);

    expect(response.status).toBe(400);
    expect(existsSync(join(project.repoPath, ".pstdio", "extensions", "no-manifest"))).toBe(false);
  });

  test("rejects an invalid extension with the validation error it failed on", async () => {
    const project = await createProject("Drop Invalid Project");

    const response = await addFolder(project.id, "invalid-extension", {
      ...extensionFiles("invalid-extension"),
      "extension.ts": "export default { label: 'Dropped' };\n",
    });

    expect(response.status).toBe(422);
    expect((await response.json()).error).toBe(
      'Extension "test.invalid-extension" declares unknown contribution "label"',
    );
    expect(existsSync(join(project.repoPath, ".pstdio", "extensions", "invalid-extension"))).toBe(false);
  });

  test("rejects an extension built for another API version with the advice to fix it", async () => {
    const project = await createProject("Drop Incompatible Project");
    const manifest = { ...JSON.parse(packageJson("old-api")), engines: { pstdio: "^0.0.9" } };

    const response = await addFolder(project.id, "old-api", {
      ...extensionFiles("old-api"),
      "package.json": JSON.stringify(manifest),
    });

    expect(response.status).toBe(422);
    expect((await response.json()).error).toContain(`add "^${legacyExtensionApi.apiVersion}" to engines.pstdio`);
  });

  test("refuses to replace a folder that already exists", async () => {
    const project = await createProject("Drop Conflict Project");
    expect((await addFolder(project.id, "twice", extensionFiles("twice"))).status).toBe(201);

    const second = await addFolder(project.id, "twice", {
      ...extensionFiles("twice"),
      "src/title.ts": 'export const title = "Replaced";\n',
    });

    expect(second.status).toBe(409);
    const target = join(project.repoPath, ".pstdio", "extensions", "twice");
    expect(readFileSync(join(target, "src", "title.ts"), "utf8")).toBe('export const title = "Dropped";\n');
  });
  test("keeps uploaded local dependencies after the scratch folder is removed", async () => {
    const project = await createProject("Upload dependencies");
    const manifest = JSON.parse(packageJson("upload-deps"));
    manifest.dependencies = { demo: "file:./vendor/demo" };
    const files = {
      ...extensionFiles("upload-deps"),
      "extension.ts":
        'import title from "demo"; export default { commands: [{ id: "hello", ref: {kind:"command",id:"hello"}, title, run() {return title;} }] };',
      "package.json": JSON.stringify(manifest),
      "vendor/demo/package.json": JSON.stringify({ name: "demo", version: "1.0.0", main: "index.ts" }),
      "vendor/demo/index.ts": 'export default "Dependency";',
    };
    const response = await addFolder(project.id, "upload-deps", files, { development: "true", skipInstall: "false" });
    expect(response.status).toBe(201);
    const target = join(project.repoPath, ".pstdio/extensions/upload-deps");
    expect(readFileSync(join(target, "node_modules/demo/index.ts"), "utf8")).toContain("Dependency");
    const refreshed = await addFolder(project.id, "upload-deps", files, { force: "true", skipInstall: "true" });
    expect(refreshed.status).toBe(201);
    const commands = await (await fixture.handle.app.request(`/v1/projects/${project.id}/extensions/commands`)).json();
    expect(commands.commands.some((command: { title: string }) => command.title === "Dependency")).toBe(true);
  });

  test("refuses install names that can replace an installed root", async () => {
    const project = await createProject("Invalid install name");
    const response = await addFolder(project.id, "invalid-name", extensionFiles("invalid-name"), {
      installName: ".",
      force: "true",
    });
    expect(response.status).toBe(400);
  });

  test("uses the manifest scope and host home for user installs", async () => {
    const project = await createProject("Host-owned upload");
    const manifest = JSON.parse(packageJson("user-tool"));
    delete manifest.pstdio;
    const response = await addFolder(
      project.id,
      "user-tool",
      {
        ...extensionFiles("user-tool"),
        "package.json": JSON.stringify(manifest),
        ".git/config": "[core]\n",
      },
      { installName: "custom-user-tool" },
    );
    expect(response.status).toBe(201);
    const body = await response.json();
    const target = join(fixture.tempRoot, "pstdio-home/extensions/custom-user-tool");
    expect(body.source.targetPath).toBe(target);
    expect(body.extension).toMatchObject({ enabled: true, scope: "global", sourcePath: target });
    expect(existsSync(join(project.repoPath, ".pstdio/extensions/custom-user-tool"))).toBe(false);
    expect(readFileSync(join(target, ".git/config"), "utf8")).toBe("[core]\n");
    const diagnostics = await (
      await fixture.handle.app.request(`/v1/projects/${project.id}/extensions/diagnostics?scope=user`)
    ).json();
    expect(diagnostics.roots).toHaveLength(1);
    expect(diagnostics.roots[0].path).toBe(join(fixture.tempRoot, "pstdio-home/extensions"));
    expect(
      diagnostics.roots[0].check.extensions.some((entry: { id: string }) => entry.id === body.source.metadata.id),
    ).toBe(true);
  });

  test("replaces only with force and preserves the installed source on invalid replacement", async () => {
    const project = await createProject("Atomic replacement");
    expect((await addFolder(project.id, "replace-tool", extensionFiles("replace-tool"))).status).toBe(201);
    const target = join(project.repoPath, ".pstdio/extensions/replace-tool/src/title.ts");
    const conflict = await addFolder(project.id, "replace-tool", extensionFiles("replace-tool"));
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).source.targetPath).toBe(join(project.repoPath, ".pstdio/extensions/replace-tool"));
    const invalid = await addFolder(
      project.id,
      "replace-tool",
      {
        ...extensionFiles("replace-tool"),
        "extension.ts": "export default { broken: true };",
      },
      { force: "true" },
    );
    expect(invalid.status).toBe(422);
    expect(readFileSync(target, "utf8")).toContain("Dropped");
    const replacement = await addFolder(
      project.id,
      "replace-tool",
      {
        ...extensionFiles("replace-tool"),
        "src/title.ts": 'export const title = "New";',
      },
      { force: "true" },
    );
    expect(replacement.status).toBe(201);
    expect(readFileSync(target, "utf8")).toContain("New");
  });

  test("installs a source inside the host project while keeping sibling dependencies", async () => {
    const project = await createProject("Host project source");
    const { mkdirSync, writeFileSync } = await import("node:fs");
    const source = join(project.repoPath, "tools/project-tool");
    mkdirSync(source, { recursive: true });
    for (const [path, content] of Object.entries(extensionFiles("project-tool"))) {
      mkdirSync(join(source, path, ".."), { recursive: true });
      writeFileSync(join(source, path), content);
    }
    const provider = join(project.repoPath, "tools/provider");
    mkdirSync(provider);
    writeFileSync(
      join(provider, "package.json"),
      JSON.stringify({ name: "provider", version: "1.0.0", main: "index.ts" }),
    );
    writeFileSync(join(provider, "index.ts"), 'export default "Sibling";');
    const manifest = JSON.parse(packageJson("project-tool"));
    manifest.dependencies = { provider: "file:../provider" };
    writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
    writeFileSync(
      join(source, "extension.ts"),
      'import title from "provider"; export default { commands: [{ id:"hello", ref:{kind:"command",id:"hello"}, title, run() {return title;} }] };',
    );
    const response = await fixture.handle.app.request(`/v1/projects/${project.id}/extensions/install`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source: { kind: "project-folder", path: "tools/project-tool" } }),
    });
    expect(response.status).toBe(201);
    expect((await response.json()).source.targetPath).toBe(join(project.repoPath, ".pstdio/extensions/project-tool"));
    const refresh = await fixture.handle.app.request(`/v1/projects/${project.id}/extensions/install`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        source: { kind: "project-folder", path: "tools/project-tool" },
        force: true,
        skipInstall: true,
      }),
    });
    expect(refresh.status).toBe(201);
    rmSync(source, { recursive: true });
    const commands = await (await fixture.handle.app.request(`/v1/projects/${project.id}/extensions/commands`)).json();
    expect(commands.commands.some((command: { title: string }) => command.title === "Sibling")).toBe(true);
    const escaping = await fixture.handle.app.request(`/v1/projects/${project.id}/extensions/install`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source: { kind: "project-folder", path: "../tool" } }),
    });
    expect(escaping.status).toBe(400);
  });
});

describe("POST /v1/projects/:projectId/extensions/install diagnostics", () => {
  test("records the full validation report of a rejected extension in the log", async () => {
    const project = await createProject("Drop Logged Invalid Project");

    const response = await addFolder(project.id, "logged-invalid", {
      ...extensionFiles("logged-invalid"),
      // A query string can carry a credential, and the report quotes each failed import.
      "extension.ts":
        'export { x } from "missing-runtime-package";\nexport { y } from "./settings.ts?token=logged-secret-value";\nexport default {};\n',
    });

    expect(response.status).toBe(422);
    await drainLogWrites();
    const logged = readFileSync(resolveDefaultLogPath(), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { event?: string; report?: string })
      .find((entry) => entry.event === "extension.install.invalid" && entry.report?.includes("logged-invalid"));
    expect(logged?.report).toContain("missing-runtime-package");
    expect(logged?.report).not.toContain("logged-secret-value");
  });
});

describe("POST /v1/projects/:projectId/extensions/install with a catalog source", () => {
  test("asks short-name clients to use a PSX ID", async () => {
    const project = await createProject("Unknown catalog entry");
    const response = await fixture.handle.app.request(`/v1/projects/${project.id}/extensions/install`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ source: { kind: "catalog", name: "not-in-catalog" } }),
    });

    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.code).toBe("extension_id_required");
    expect(body.error).toContain("PSX");
  });
});
