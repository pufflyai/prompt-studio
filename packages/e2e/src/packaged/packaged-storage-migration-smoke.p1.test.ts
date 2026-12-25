import { expect, test } from "bun:test";
import type { ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { folderProjectInput } from "../helpers/folder-project";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { setupPackagedSmokeTests } from "./packaged-smoke-setup";

setupPackagedSmokeTests();

test("packaged extensions own retryable data versions across concurrent calls and restart", async () => {
  const root = mkdtempSync(join(tmpdir(), "packaged-storage-migration-"));
  let child: ChildProcess | undefined;
  try {
    let runtime = await startPackagedServe(root);
    child = runtime.child;
    const request = async (path: string, body: unknown) => {
      const response = await fetch(runtime.baseUrl + path, {
        method: "POST",
        headers: { ...runtimeAuthorization(runtime.descriptor), "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const value = await response.json();
      expect(response.status, JSON.stringify(value)).toBeLessThan(300);
      return value;
    };
    const folder = join(root, "project");
    mkdirSync(folder);
    const project = await request("/v1/projects", folderProjectInput({ name: "Migrations" }, folder));
    const sourcePath = join(root, "migrations");
    mkdirSync(sourcePath);
    writeFileSync(
      join(sourcePath, "package.json"),
      JSON.stringify({
        name: "migrations",
        publisher: "test",
        version: "1.0.0",
        main: "./extension.ts",
        engines: { pstdio: `^${recordsExtensionApi.apiVersion}` },
      }),
    );
    writeFileSync(
      join(sourcePath, "extension.ts"),
      `export default { storage: { kinds: { imported: {}, attempt: {}, state: {}, note: {} } }, resourceKinds: [{ id: "note", ref: {kind:"resource-kind",id:"note"}, prefix: "NT" }], commands: [{
        id: "import", ref: { kind: "command", id: "import" }, title: "Import",
        params: { version: { type: "number", required: true }, fail: { type: "boolean" } },
        async run(ctx, params) {
          const { records } = ctx.storage;
          await records.migrate(params.version, async (previous, migration) => {
            const id = migration.id("source", "nt");
            await records.commit({
              operationId: migration.id("import", "op"),
              edits: [{ id, kind: "imported", replace: { source: "imported", position: migration.position(0, "source") } }]
            });
            const attempts = ((await records.get("progress"))?.value.attempts ?? 0) + 1;
            await records.commit({
              operationId: records.ids.create(),
              edits: [
                { id: records.ids.create(), kind: "attempt", replace: { previous } },
                { id: "progress", kind: "state", replace: { sourceId: id, attempts, previous } }
              ]
            });
            if (params.fail) throw new Error("Import interrupted");
            await Bun.sleep(20);
          });
          const position = records.positions.between(null, null);
          const { sourceId, previous, attempts } = (await records.get("progress")).value;
          return { id: records.ids.create("nt"), allocated: await ctx.resources.allocate({
              kind: "note", idPrefix: "nt", operationId: records.ids.create(), record: { kind: "note", value: { position } }
            }),
            positions: [position, records.positions.between(position, null)], sourceId,
            importedPosition: (await records.get(sourceId)).value.position,
            imports: await records.count({ kind: "imported" }), attempts, previous,
            recordAttempts: await records.count({ kind: "attempt" }),
            missing: await records.get("missing") ?? null };
        }
      }] };`,
    );
    await request(`/v1/projects/${project.id}/extensions/installed/migrations/enable`, {
      extensionId: "test.migrations",
      name: "migrations",
      displayName: "Migrations",
      sourceKind: "local_path",
      sourcePath,
      manifest: { name: "migrations" },
    });
    const execute = async (params: Record<string, unknown>) => {
      const result = await request(
        `/v1/projects/${project.id}/extensions/commands/test.migrations.command.import/execute`,
        { params },
      );
      if (result.outcome.ok) {
        const { id, positions, sourceId, allocated, importedPosition } = result.outcome.value;
        expect(id).toMatch(/^nt_[0-9A-Za-z]{22}$/);
        expect(sourceId).toMatch(/^nt_[0-9A-Za-z]{22}$/);
        expect(allocated.id).toMatch(/^nt_[0-9A-Za-z]{22}$/);
        expect(allocated.shorthand).toMatch(/^NT-\d+$/);
        expect(positions[0] < positions[1]).toBe(true);
        expect(importedPosition < positions[0]).toBe(true);
      }
      return result;
    };
    expect(await execute({ version: 1, fail: true })).toMatchObject({ outcome: { ok: false } });
    expect(await execute({ version: 1 })).toMatchObject({
      outcome: { ok: true, value: { attempts: 2, recordAttempts: 2, previous: 0, missing: null, imports: 1 } },
    });
    const concurrent = await Promise.all([execute({ version: 2 }), execute({ version: 2 })]);
    for (const result of concurrent)
      expect(result).toMatchObject({
        outcome: { ok: true, value: { attempts: 3, recordAttempts: 3, previous: 1, imports: 2 } },
      });
    await stopProcess(child);
    child = undefined;
    runtime = await startPackagedServe(root);
    child = runtime.child;
    const restarted = await execute({ version: 2 });
    expect(restarted.outcome.value.sourceId).toBe(concurrent[0].outcome.value.sourceId);
    expect(restarted.outcome.value.importedPosition).toBe(concurrent[0].outcome.value.importedPosition);
    expect(restarted).toMatchObject({
      outcome: { ok: true, value: { attempts: 3, recordAttempts: 3, previous: 1, imports: 2 } },
    });
  } finally {
    if (child) await stopProcess(child);
    rmSync(root, { recursive: true, force: true });
  }
});
