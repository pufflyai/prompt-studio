import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AssetReference, RecordOutcome, RecordView, ResourceIdentity } from "@pstdio/sdk/extensions";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { folderProjectInput } from "../helpers/folder-project";
import { runtimeAuthorization, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { setupPackagedSmokeTests } from "./packaged-smoke-setup";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";

setupPackagedSmokeTests();

test(
  "packaged public storage saves document edits atomically and survives restarts",
  async () => {
    const root = mkdtempSync(join(tmpdir(), "packaged-grouped-storage-"));
    const source = join(root, "source");
    mkdirSync(source);
    const bundle = await Bun.build({
      entrypoints: [join(import.meta.dir, "fixtures/grouped-storage-extension.ts")],
      target: "bun",
    });
    if (!bundle.success) throw new AggregateError(bundle.logs, "Could not build the public SDK fixture");
    await Bun.write(join(source, "extension.js"), bundle.outputs[0]!);
    writeFileSync(
      join(source, "package.json"),
      JSON.stringify({
        name: "shared-notes",
        publisher: "example",
        version: "1.0.0",
        type: "module",
        main: "extension.js",
        engines: { pstdio: `^${recordsExtensionApi.apiVersion}` },
      }),
    );
    const env = { PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify([{ source, installName: "shared-notes" }]) };
    let host = await startPackagedServe(root, env);
    const post = (path: string, body: unknown) =>
      fetch(`${host.baseUrl}/v1${path}`, {
        method: "POST",
        headers: { ...runtimeAuthorization(host.descriptor), "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const command = async <T>(projectId: string, id: string, params: unknown = {}) => {
      const response = await post(
        `/projects/${projectId}/extensions/commands/example.shared-notes.command.${id}/execute`,
        { params },
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as { outcome: { ok: boolean; value: T } };
      expect(body.outcome).toMatchObject({ ok: true });
      return body.outcome.value;
    };
    const read = (id: string) => command<{ note: RecordView; caption: RecordView }>(id, "read");
    try {
      const created = await post("/projects", folderProjectInput({ name: "Shared notes" }, root));
      expect(created.status).toBe(201);
      const project = (await created.json()) as { id: string };
      expect(await command(project.id, "collection-observation")).toEqual({
        stale: false,
        saved: true,
        migrationAllowed: true,
        value: { title: "Newer title", position: "position" },
      });
      await command(project.id, "commit", {
        group: {
          operationId: "initialize",
          edits: [
            { id: "note", kind: "note", replace: { body: "" } },
            { id: "caption", kind: "value", replace: { caption: "" } },
          ],
        },
      });
      const initial = await read(project.id);
      await command(project.id, "seed-query-records");
      const expectSelected = async () => {
        const selected = await command<{
          page: { rows: { fields: { rank: number } }[] };
          next: { rows: { fields: { rank: number } }[]; after?: string };
          rows: RecordView[];
          count: { count: number };
          scalarText: { rows: { fields: { rank: number } }[] };
        }>(project.id, "query-records");
        expect(selected.page.rows.map((row) => row.fields.rank)).toEqual([1, 2]);
        expect(selected.next.rows.map((row) => row.fields.rank)).toEqual([3]);
        expect(selected.next.after).toBeUndefined();
        expect(selected.rows.map((row) => row.value)).toEqual([
          { state: "ready", rank: 1, body: "full \ud800 value" },
          { state: "ready", rank: 2, body: "full\u0000value" },
        ]);
        expect(selected.count.count).toBe(3);
        expect(selected.scalarText.rows.map((row) => row.fields)).toEqual([{ rank: 2 }]);
      };
      await expectSelected();
      const allocated = await command<{ id: string; shorthand: string }>(project.id, "allocate");
      const identity: ResourceIdentity = { ...allocated, kind: "note", aliases: [] };
      expect(await command(project.id, "identity", { id: allocated.id })).toEqual(identity);
      expect(await command(project.id, "find-number", { shorthand: allocated.shorthand })).toEqual([identity]);
      expect(await command(project.id, "number-event")).toMatchObject({
        kind: "event",
        extensionId: "pstdio",
        id: "resource.renumbered",
      });
      const cached = await command<{
        before: RecordView;
        reads: { record: RecordView; fixed: unknown }[];
      }>(project.id, "check-read-cache");
      // Observation tokens cover the whole owner. Unrelated commits can advance them.
      const unchangedCaption = { ...initial.caption, at: expect.any(String) };
      expect(cached.before).toEqual(unchangedCaption);
      expect(cached.reads).toEqual(
        Array.from({ length: 3 }, () => ({
          record: unchangedCaption,
          fixed: { saved: true },
        })),
      );
      const image = await command<AssetReference>(project.id, "stage", {
        operationId: "image",
        content: "first image",
      });
      const edit = (operationId: string, text: string, asset: AssetReference) => ({
        operationId,
        localGuards: [initial.note, initial.caption].map(({ id, at }) => ({ id, at })),
        edits: [
          {
            id: initial.note.id,
            kind: "note",
            text: { "/body": [{ kind: "text.insert", index: 0, text }] },
            set: { "/image": { $asset: asset } },
          },
          { id: initial.caption.id, kind: "value", replace: { caption: `${text} caption` } },
        ],
      });
      const group = edit("first-caller", "First", image);
      expect((await command<RecordOutcome>(project.id, "commit", { group })).state).toBe("saved-locally");
      expect((await command<RecordOutcome>(project.id, "commit", { group })).state).toBe("saved-locally");
      const replacement = await command<AssetReference>(project.id, "stage", {
        operationId: "replacement",
        content: "second image",
      });
      const stale = await command<RecordOutcome>(project.id, "commit", {
        group: edit("second-caller", "Second", replacement),
      });
      expect(stale).toMatchObject({ operationId: "second-caller", state: "refused" });
      expect((await read(project.id)).caption.value.caption).toBe("First caption");
      await stopProcess(host.child);
      host = await startPackagedServe(root, env);
      await expectSelected();
      expect((await command<RecordOutcome>(project.id, "outcome", { operationId: "second-caller" })).state).toBe(
        "refused",
      );
      expect(await command(project.id, "identity", { id: allocated.id })).toEqual(identity);
      expect(await command(project.id, "find-number", { shorthand: allocated.shorthand })).toEqual([identity]);
      const final = await read(project.id);
      expect(final.caption.value.caption).toBe("First caption");
      expect(final.note.value.image).toEqual({ $asset: image });
      expect(final.note.value.body).toBe("First");
      await stopProcess(host.child);
      host = await startPackagedServe(root, env);
      // A restart can advance the project observation. Both records must still
      // share one observation, with every durable field and revision unchanged.
      const reopened = await read(project.id);
      expect(reopened.note.at).toBeString();
      expect(reopened.caption.at).toBe(reopened.note.at);
      expect(reopened).toEqual({
        note: { ...final.note, at: reopened.note.at },
        caption: { ...final.caption, at: reopened.note.at },
      });
      const later = await command<RecordOutcome>(project.id, "commit", {
        group: {
          operationId: "later-save",
          localGuards: [{ id: reopened.caption.id, at: reopened.caption.at }],
          edits: [{ id: final.caption.id, kind: "value", replace: { caption: "Later caption" } }],
        },
      });
      expect(later.state).toBe("saved-locally");
      expect((await read(project.id)).caption.value.caption).toBe("Later caption");
    } finally {
      await stopProcess(host.child);
      rmSync(root, { recursive: true, force: true });
    }
  },
  PACKAGED_TEST_TIMEOUT,
);
