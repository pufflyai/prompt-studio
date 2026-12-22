import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProjectExtensionInstance } from "pst-api-contracts";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { folderProjectInput } from "../helpers/folder-project";
import { waitForProcessReady } from "../scripts/process-readiness";
import { reviewExtensionReplacement } from "./packaged-extension-replacement";
import { PACKAGED_BINARY_PATH } from "./packaged-helpers";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { setupPackagedSmokeTests } from "./packaged-smoke-setup";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";

setupPackagedSmokeTests();

test(
  "compiled CLI publishes immutable packages, shares enable state and adopts a complete revision",
  async () => {
    const root = mkdtempSync(join(tmpdir(), "packaged-extension-publication-"));
    const home = join(root, "home");
    const repo = join(root, "repo");
    const source = join(root, "source");
    for (const path of [home, repo, source]) mkdirSync(path);
    writeFileSync(
      join(source, "package.json"),
      JSON.stringify({
        name: "unrelated",
        publisher: "example",
        version: "1.0.0",
        main: "extension.ts",
        engines: { pstdio: `^${recordsExtensionApi.apiVersion}` },
      }),
    );
    writeFileSync(
      join(source, "extension.ts"),
      `const get=async(ctx,id)=>(await ctx.storage.records.get(id))?.value.data;
    const set=(ctx,id,data)=>ctx.storage.records.commit({operationId:ctx.storage.records.ids.create(),edits:[{id,kind:"setting",replace:{data}}]});
    export default {storage:{kinds:{setting:{}}}, commands: [{ id: "migrate", ref: { kind: "command", id: "migrate" }, title: "Migrate", async run(ctx) { await ctx.storage.records.migrate(1, async () => { await set(ctx,"migration", "ran"); }); return await get(ctx,"migration"); } }] };`,
    );
    let host = await startPackagedServe(home);
    try {
      const response = await fetch(`${host.baseUrl}/v1/projects`, {
        method: "POST",
        headers: { ...runtimeAuthorization(host.descriptor), "content-type": "application/json" },
        body: JSON.stringify(folderProjectInput({ name: "Publication" }, repo)),
      });
      expect(response.status).toBe(201);
      const project = (await response.json()) as { id: string };
      mkdirSync(join(repo, ".pstdio"), { recursive: true });
      writeFileSync(join(repo, ".pstdio", "config.json"), JSON.stringify({ project_id: project.id }));
      const run = (...args: string[]) => {
        const result = spawnSync(PACKAGED_BINARY_PATH, args, {
          cwd: repo,
          env: {
            ...process.env,
            PSTDIO_HOME: home,
            PSTDIO_API_URL: host.baseUrl,
            PSTDIO_API_TOKEN: host.descriptor.token,
          },
          encoding: "utf8",
        });
        if (result.status !== 0) throw new Error(result.stderr || result.stdout);
        return result.stdout;
      };
      run("extensions", "add", source, "--name", "unrelated", "--skip-install");
      expect(JSON.parse(run("extensions", "publication", "list"))[0].value).toBe(null);
      expect(JSON.parse(run("extensions", "publication", "publish", "unrelated")).status).toBe("saved-locally");
      const saved = JSON.parse(run("extensions", "publication", "list"))[0];
      expect(saved.value.revision).toBe(saved.asset.sha256);
      expect(saved.value.version).toBe("1.0.0");
      const headers = runtimeAuthorization(host.descriptor);
      const url = `${host.baseUrl}/v1/projects/${project.id}/extensions`;
      const extensions = async (signal?: AbortSignal) => {
        const response = await fetch(`${host.baseUrl}/v1/projects/${project.id}/extensions`, {
          headers: runtimeAuthorization(host.descriptor),
          signal,
        });
        expect(response.status).toBe(200);
        return ((await response.json()) as { extensions: ProjectExtensionInstance[] }).extensions;
      };
      const previous = (await extensions()).find((entry) => entry.enabled)!;
      const migrated = await fetch(`${url}/commands/example.unrelated.command.migrate/execute`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ params: {} }),
      });
      expect(migrated.status).toBe(200);
      expect(((await migrated.json()) as { outcome: { value: unknown } }).outcome.value).toBe("ran");
      expect(JSON.parse(run("extensions", "publication", "adopt", "example.unrelated")).status).toBe("active");
      const active = (await extensions()).find((entry) => entry.enabled)!;
      expect(active.id).not.toBe(previous.id);
      expect(JSON.parse(active.id.slice("project-extension:".length))[0]).toBe(project.id);
      expect(active.sourcePath).not.toBe(source);
      run("extensions", "publication", "disable", "example.unrelated");
      expect(JSON.parse(run("extensions", "publication", "list"))[0].value.enabled).toBe(false);
      expect((await fetch(`${url}/${encodeURIComponent(active.id)}`, { method: "DELETE", headers })).status).toBe(204);
      // Adoption leaves the original user folder on disk. Startup rediscovers it as disabled,
      // which changes the affected projects bound to the replacement approval.
      await stopProcess(host.child);
      host = await startPackagedServe(home);
      const original = await waitForProcessReady(host.child, "Original extension discovery", async (signal) =>
        (await extensions(signal)).find((entry) => entry.sourcePath === previous.sourcePath),
      );
      expect(original.enabled).toBe(false);
      const replacement = await reviewExtensionReplacement(
        host.descriptor,
        project.id,
        "example.unrelated",
        "unrelated",
      );
      run("extensions", "add", source, "--skip-install", ...replacement);
      run("extensions", "publication", "publish", "unrelated");
      const republished = JSON.parse(run("extensions", "publication", "list"))[0];
      expect(republished.deleted).toBe(false);
      expect(republished.value.revision).toBe(republished.asset.sha256);
    } finally {
      await stopProcess(host.child);
      rmSync(root, { recursive: true, force: true });
    }
  },
  PACKAGED_TEST_TIMEOUT,
);
