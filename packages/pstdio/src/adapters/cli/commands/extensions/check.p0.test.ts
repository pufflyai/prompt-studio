import { afterAll, describe, expect, mock, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "@pstdio/sdk/extensions";
import { checkExtensions } from "pstdio-extensions";
import { createHandler } from "./check";

const sources: string[] = [];
afterAll(() => {
  for (const source of sources) rmSync(source, { recursive: true, force: true });
});

const writeSource = (range: string) => {
  const source = mkdtempSync(join(tmpdir(), "check-source-"));
  sources.push(source);
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      name: "tool",
      publisher: "test",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: range },
    }),
  );
  writeFileSync(join(source, "extension.ts"), "export default {};\n");
  return source;
};

const makeCheck = (extensionsRoot: string, errorCount = 0) => ({
  extensionsRoot,
  extensionsRootExists: true,
  errorCount,
  warningCount: 0,
  extensions: [],
  commands: [],
  middlewares: [],
  hooks: [],
  schedules: [],
  artifactMounts: [],
  commandPaletteContributions: [],
  commandPaletteResources: [],
  themes: [],
  fileIconThemes: [],
  menuContributions: [],
  modes: [],
  pages: [],
  views: [],
  viewMenus: [],
  placements: [],
  resourceKinds: [],
  resourceHierarchyProviders: [],
  navigationItems: [],
  navigationTrees: [],
  statusBarItems: [],
  activityItems: [],
  settingsSections: [],
  settingsPanels: [],
  keybindings: [],
  settingsDefinitions: [],
  templates: [],
  skills: [],
  diagnostics: [],
  hostCompatibility: {
    status: "verified" as const,
    host: { host: "dashboard" as const, hostVersion: "0.25.2", capabilities: {} },
    diagnostics: [],
  },
});

const makeDeps = () => ({
  cwd: () => "/client/project",
  findProjectRoot: () => "/client/project",
  readConfig: () => ({ project_id: "project" }),
  ensureApi: async () => undefined,
  apiUrl: () => "http://127.0.0.1:19840",
  diagnostics: mock(async () => ({
    roots: [{ scope: "user" as const, path: "/host/extensions", check: makeCheck("/host/extensions") }],
  })),
  checkLocal: checkExtensions,
  log: mock((_message: string) => {}),
});
describe("extensions check", () => {
  test("checks installed roots on the host", async () => {
    const deps = makeDeps();
    await createHandler(deps)({ scope: "user", json: true } as never);
    expect(deps.diagnostics).toHaveBeenCalledWith("project", { scope: "user" });
    const report = JSON.parse(deps.log.mock.calls[0]![0]);
    expect(report.target).toEqual({ kind: "installed", projectId: "project", host: "http://127.0.0.1:19840" });
    expect(report.checks[0]).toMatchObject({ scope: "user", extensionsRoot: "/host/extensions" });
  });
  test("names the installed target and that the versions belong to this pst", async () => {
    const deps = makeDeps();
    await createHandler(deps)({} as never);
    const output = deps.log.mock.calls[0]![0];
    expect(output).toContain("Checked: extensions installed on the host at http://127.0.0.1:19840");
    expect(output).toContain(`This pst: extension API ${EXTENSION_API_VERSION}`);
  });
  test("names the source folder and the manifest range it compared", async () => {
    const deps = makeDeps();
    const source = writeSource(`^${EXTENSION_API_VERSION}`);
    await createHandler(deps)({ source, json: true } as never);
    const report = JSON.parse(deps.log.mock.calls[0]![0]);
    expect(report.target).toEqual({ kind: "source", path: source });
    expect(report.versions).toMatchObject({
      extensionApi: EXTENSION_API_VERSION,
      manifestRange: `^${EXTENSION_API_VERSION}`,
    });
    expect(report.check.errorCount).toBe(0);
  });
  test("separates a tool version mismatch from broken extension code", async () => {
    const deps = makeDeps();
    const source = writeSource("^99.0.0");
    await expect(createHandler(deps)({ source } as never)).rejects.toThrow("error(s)");
    const output = deps.log.mock.calls[0]![0];
    expect(output).toContain(`Checked: source folder ${source}`);
    expect(output).toContain("Manifest extension API range: ^99.0.0");
    expect(output).toContain(`this pst provides ${EXTENSION_API_VERSION}`);
    expect(output).not.toContain("this host");
  });
  test("reports host validation failures", async () => {
    const deps = makeDeps();
    deps.diagnostics.mockResolvedValueOnce({
      roots: [{ scope: "user", path: "/host/extensions", check: makeCheck("/host/extensions", 1) }],
    });
    await expect(createHandler(deps)({} as never)).rejects.toThrow("1 error(s)");
  });
});

test("installed and source checks name the rejected contract diagnostic", async () => {
  const code = "command_contract_params_mismatch";
  const local = makeDeps();
  const source = writeSource(`^${EXTENSION_API_VERSION}`);
  writeFileSync(
    join(source, "extension.ts"),
    `export default {commands:[{
 id:"find",title:"Find",ref:{kind:"command",id:"find"},run:()=>1,
 implements:[{kind:"contract",extensionId:"other.tool",id:"search",schema:{query:{type:"text"}}}]
 }]};`,
  );
  await expect(createHandler(local)({ source } as never)).rejects.toThrow("error(s)");
  expect(local.log.mock.calls[0]![0]).toContain(code);
  const installed = {
    ...makeDeps(),
    diagnostics: async () => ({
      roots: [
        {
          scope: "user" as const,
          path: "/host/extensions",
          check: {
            ...makeCheck("/host/extensions", 1),
            diagnostics: [{ code, message: "Missing query", severity: "error" as const }],
          },
        },
      ],
    }),
  };
  await expect(createHandler(installed)({} as never)).rejects.toThrow("error(s)");
  expect(installed.log.mock.calls[0]![0]).toContain(code);
});

test("reports installed instance failures even when directory checks pass", async () => {
  const deps = makeDeps();
  const installed = [
    {
      extensionId: "demo.lab",
      sourcePath: "/host/extensions/lab",
      code: "extension_import_failed",
      message: "Missing demo-dep",
    },
  ];
  const handler = createHandler({ ...deps, diagnostics: async () => ({ ...(await deps.diagnostics()), installed }) });
  for (const json of [true, false]) await expect(handler({ json } as never)).rejects.toThrow("1 error");
  expect(JSON.parse(deps.log.mock.calls[0]![0]).installed).toEqual(installed);
  expect(deps.log.mock.calls[1]![0]).toContain("demo.lab");
  expect(deps.log.mock.calls[1]![0]).toContain("Missing demo-dep");
});
