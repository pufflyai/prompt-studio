import { describe, expect } from "bun:test";
import { join, resolve } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { folderProjectInput } from "../../test-utils/folder-project-input";
import { type TestHome, testProjectHome } from "../../test-utils/test-project-home";
import { writeProvisionHarnessExtension } from "../../test-utils/write-provision-harness-extension";
import { installExtensionSource } from "../extensions/install-extension-source";

const REPO_ROOT = resolve(import.meta.dir, "../../../../..");
const fixtureAgents = [
  {
    id: "pstdio.workbench-fixture.harness.fake",
    extensionId: "pstdio.workbench-fixture",
    name: "Fake Agent",
    availability: { type: "INSTALLED" },
    capabilities: ["SessionFork"],
    supportsModels: true,
  },
  ...[
    ["native-action", "Native action fixture"],
    ["native-modes", "Native modes fixture"],
  ].map(([id, name]) => ({
    id: `pstdio.workbench-fixture.harness.${id}`,
    extensionId: "pstdio.workbench-fixture",
    name,
    availability: { type: "INSTALLED" },
    params: { planning: { type: "boolean", label: "Planning", defaultValue: false, control: "command" } },
    capabilities: ["SessionFork"],
    supportsModels: true,
  })),
];

const preinstall = async ({ mode, home }: TestHome) => {
  // Establish a fresh SQLite home before installing any user-selected tools.
  if (mode.storage === "records") openSqliteDatabase({ home, experimental: true }).close();
  await installExtensionSource({ source: resolve(REPO_ROOT, "packages/workbench-fixture"), extensionApiMode: mode });
};

describe("harness registry", () => {
  testProjectHome(
    "installs default harness extensions before serving agent info",
    async ({ open }) => {
      process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([
        { source: resolve(REPO_ROOT, "packages/workbench-fixture"), installName: "workbench-fixture" },
      ]);

      const { app, close } = await open();

      try {
        const res = await app.request("/v1/agents/query");
        const agents = (await res.json()).items as Array<{ id: string; name: string; availability: { type: string } }>;

        expect(agents).toEqual(fixtureAgents);
      } finally {
        await close();
      }
    },
    40_000,
  );

  testProjectHome(
    "resolves harnesses from extensions the user installed into PSTDIO_HOME, before any project exists",
    async (fixture) => {
      const { open } = fixture;
      // The user decides what lives in PSTDIO_HOME/extensions (`pst extensions add`);
      // the host only loads what is there.
      await preinstall(fixture);

      const { app, close } = await open();

      try {
        const res = await app.request("/v1/agents/query");
        const agents = (await res.json()).items as Array<{ id: string; name: string; availability: { type: string } }>;

        expect(agents).toEqual(fixtureAgents);
      } finally {
        await close();
      }
    },
    40_000,
  );

  testProjectHome(
    "project-create selection disables unselected harness extensions and scopes listings",
    async (fixture) => {
      const { open, root: tempRoot, mode } = fixture;
      await preinstall(fixture);
      const secondHarness = writeProvisionHarnessExtension(
        join(tempRoot, "sources-selection"),
        {
          installName: "second-harness",
          localId: "second",
          skillsDir: ".second/skills",
        },
        mode,
      );
      await installExtensionSource({ source: secondHarness, extensionApiMode: mode });

      const { app, close } = await open();

      try {
        // Leaving the second harness unselected at create disables its extension for this project.
        const project = await (
          await app.request("/v1/projects", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(
              folderProjectInput({ name: "fake-only", agents: ["pstdio.workbench-fixture.harness.fake"] }),
            ),
          })
        ).json();

        const scoped = (await (await app.request(`/v1/agents/query?projectId=${project.id}`)).json()).items as Array<{
          id: string;
        }>;
        expect(scoped.map((agent) => agent.id)).toEqual(fixtureAgents.map((agent) => agent.id));

        // Globally both harnesses stay installed and listed.
        const globalInfo = (await (await app.request("/v1/agents/query")).json()).items as Array<{ id: string }>;
        expect(globalInfo.map((agent) => agent.id).sort()).toEqual(
          ["pstdio.second-harness.harness.second", ...fixtureAgents.map((agent) => agent.id)].sort(),
        );

        // Sessions in that project cannot use the disabled harness.
        const sessionRes = await app.request("/v1/sessions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            project_id: project.id,
            title: "blocked",
            prompt: "blocked",
            agent: "pstdio.second-harness.harness.second",
          }),
        });
        expect(sessionRes.status).toBe(400);
      } finally {
        await close();
      }
    },
    60_000,
  );
});
