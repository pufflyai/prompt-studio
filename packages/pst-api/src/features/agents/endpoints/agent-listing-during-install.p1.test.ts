import { afterAll, expect } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openSqliteDatabase } from "pst-db/sqlite";
import { createExtensionProbe } from "../../../test-utils/extension-probe";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { testProjectHome } from "../../../test-utils/test-project-home";
import { installExtensionSource } from "../../extensions/install-extension-source";

// The harness runs in its extension worker, so it reaches the test through a probe.
const probe = createExtensionProbe();

afterAll(() => probe.stop());
const packageJson = (name: string, apiVersion: string) =>
  JSON.stringify({
    name,
    version: "1.0.0",
    publisher: "pstdio",
    main: "./extension.ts",
    type: "module",
    engines: { pstdio: `^${apiVersion}` },
  });

// The first availability probe waits for the test, so an install can land while the listing runs.
const writeHarnessExtension = (root: string, apiVersion: string) => {
  const sourcePath = join(root, "listed-harness");
  mkdirSync(sourcePath, { recursive: true });
  writeFileSync(join(sourcePath, "package.json"), packageJson("listed-harness", apiVersion));
  writeFileSync(
    join(sourcePath, "extension.ts"),
    `const run = () => ({ done: Promise.resolve({ status: "completed" }), stop: () => {} });
export default {
  harnesses: [{
    id: "listed",
    ref: { kind: "harness", id: "listed" },
    label: "Listed",
    capabilities: () => [],
    detect: async () => {
      ${probe.call('{ kind: "detect" }')};
      return { available: true };
    },
    start: run,
    resume: run,
    dispose: () => void ${probe.request('{ kind: "dispose" }')},
  }],
};
`,
  );
  return sourcePath;
};

const uploadExtension = (name: string, apiVersion: string) => {
  const body = new FormData();
  body.append("kind", "upload");
  body.append("installName", name);
  body.append("folderName", name);
  body.append("skipInstall", "true");
  body.append("files", new File([packageJson(name, apiVersion)], "package.json"));
  body.append("files", new File(["export default {};\n"], "extension.ts"));
  return body;
};

testProjectHome(
  "lists an unchanged harness while another extension installs",
  async ({ open, root: tempRoot, mode, home }) => {
    // Initialize the database before installing anything into an empty SQLite home.
    if (mode.storage === "records") openSqliteDatabase({ home, experimental: true }).close();
    await installExtensionSource({
      extensionApiMode: mode,
      source: writeHarnessExtension(join(tempRoot, "sources"), mode.apiVersion),
      skipInstall: true,
    });
    let releaseGate = () => {};
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    const entered = Promise.withResolvers<void>();
    const detectEntered = entered.promise;
    let detects = 0;
    const released: string[] = [];
    probe.answer(async (value) => {
      const kind = (value as { kind?: string } | null)?.kind;
      if (kind === "dispose") released.push("listed");
      if (kind === "detect" && ++detects === 1) {
        entered.resolve();
        await gate;
      }
      return null;
    });
    const { app, close } = await open();

    try {
      const project = (await (
        await app.request("/v1/projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(folderProjectInput({ name: "Listing" })),
        })
      ).json()) as { id: string };

      const listing = app.request("/v1/agents/query");
      await detectEntered;

      const installed = await app.request(`/v1/projects/${project.id}/extensions/install`, {
        method: "POST",
        body: uploadExtension("unrelated-tool", mode.apiVersion),
      });
      expect(installed.status, JSON.stringify(await installed.clone().json())).toBe(201);
      // A listing that starts after the install sees the new extension set.
      expect((await app.request("/v1/agents/query")).status).toBe(200);
      releaseGate();

      const response = await listing;
      expect((await response.json()).items).toEqual([
        expect.objectContaining({ id: "pstdio.listed-harness.harness.listed", availability: { type: "INSTALLED" } }),
      ]);
      expect(response.status).toBe(200);
      expect(released).toEqual([]);
    } finally {
      releaseGate();
      await close();
    }
  },
);
