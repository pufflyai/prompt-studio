import { expect, spyOn, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { querySkillsHandler, querySkillsRoute } from "../../features/skills/endpoints/query-skills";
import type { AppBindings } from "../../types";
import { skillCatalogFixture } from "./catalog.fixture";
import { StaleRecordSkill } from "./values";

const skill = (name: string) => ({ name, description: name, files: { "SKILL.md": `# ${name}` } });

const pauseAssets = (f: Awaited<ReturnType<typeof skillCatalogFixture>>) => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const forAssets = f.state.records.forAssets.bind(f.state.records);
  let cancelled = false;
  const spy = spyOn(f.state.records, "forAssets").mockImplementation((owner) => {
    const assets = forAssets(owner);
    return {
      ...assets,
      async read(ref) {
        const reader = (await assets.read(ref)).getReader();
        return new ReadableStream<Uint8Array>({
          async pull(controller) {
            entered.resolve();
            await release.promise;
            if (cancelled) return;
            const next = await reader.read();
            if (next.done) {
              controller.close();
              reader.releaseLock();
            } else controller.enqueue(next.value);
          },
          async cancel(reason) {
            cancelled = true;
            release.resolve();
            await reader.cancel(reason);
            reader.releaseLock();
          },
        });
      },
    };
  });
  return {
    entered: entered.promise,
    release: () => release.resolve(),
    get cancelled() {
      return cancelled;
    },
    restore: () => spy.mockRestore(),
  };
};

test("an off-page record change refreshes the next agent read without a runtime restart and ignores unrelated kinds", async () => {
  const f = await skillCatalogFixture();
  try {
    const installed = await f.install("skills", ["records"]);
    await installed.records.commit({
      operationId: "seed",
      edits: ["a", "b", "z"].map((id) => ({ id, kind: "skill", replace: skill(id) })),
    });
    const first = await f.service.query("p", { limit: 1 });
    const generation = f.catalog.readPublishedSnapshot("p")!.generation;
    let changes = 0;
    const changed = Promise.withResolvers<void>();
    const stop = await f.service.watch("p", () => {
      changes++;
      changed.resolve();
    });
    await installed.records.commit({
      operationId: "hidden",
      edits: [{ id: "hidden", kind: "hidden", replace: skill("hidden") }],
    });
    expect(changes).toBe(0);
    await installed.records.commit({
      operationId: "off-page",
      edits: [{ id: "z", kind: "skill", set: { "/description": "Changed after first page" } }],
    });
    await changed.promise;
    expect(changes).toBe(1);
    expect((await f.service.getByName("p", "z"))?.description).toBe("Changed after first page");
    expect(f.catalog.readPublishedSnapshot("p")!.generation).toBe(generation);
    expect((await f.service.query("p", { cursor: first.nextCursor! })).items.map((row) => row.name)).toEqual([
      "b",
      "z",
    ]);
    stop();
    await f.service.close();
    await installed.records.commit({
      operationId: "after-close",
      edits: [{ id: "z", kind: "skill", set: { "/description": "Closed" } }],
    });
    expect(changes).toBe(1);
  } finally {
    await f.close();
  }
});

test("disabling an admitted source cancels its actual asset stream and cannot publish stale content or diagnostics", async () => {
  const f = await skillCatalogFixture();
  let paused: ReturnType<typeof pauseAssets> | undefined;
  try {
    const installed = await f.install("skills", ["records"]);
    const asset = await f.state.records
      .forAssets({ projectId: "p", ownerId: "example.skills" })
      .stage({ operationId: "file", source: new Blob(["# Asset skill"]) });
    await installed.records.commit({
      operationId: "seed",
      edits: [{ id: "a", kind: "skill", replace: { ...skill("asset"), files: { "SKILL.md": { $asset: asset } } } }],
    });
    paused = pauseAssets(f);
    const app = new OpenAPIHono<AppBindings>().openapi(
      querySkillsRoute,
      querySkillsHandler({ skillService: f.service }),
    );
    const pending = app.request("/projects/p/skills/query");
    await paused.entered;
    await f.instances.update(installed.instance.id, { enabled: false });
    f.catalog.invalidate({ projectId: "p", reason: "enablement_changed" });
    expect((await pending).status).toBe(400);
    expect(paused.cancelled).toBe(true);
    expect(f.catalog.readContributionDiagnostics("p")).toEqual([]);
    expect(await f.service.list("p")).toEqual([]);
  } finally {
    paused?.release();
    paused?.restore();
    await f.close();
  }
});

test("closing the catalog aborts asset reads and drains owned change callbacks before returning", async () => {
  const callbackEntered = Promise.withResolvers<void>(),
    callbackRelease = Promise.withResolvers<void>();
  let pauseCallback = false;
  const f = await skillCatalogFixture({
    onChanged: async () => {
      if (pauseCallback) {
        callbackEntered.resolve();
        await callbackRelease.promise;
      }
    },
  });
  let paused: ReturnType<typeof pauseAssets> | undefined;
  try {
    const installed = await f.install("skills", ["records"]);
    const asset = await f.state.records
      .forAssets({ projectId: "p", ownerId: "example.skills" })
      .stage({ operationId: "file", source: new Blob(["# Asset skill"]) });
    await installed.records.commit({
      operationId: "seed",
      edits: [{ id: "a", kind: "skill", replace: { ...skill("asset"), files: { "SKILL.md": { $asset: asset } } } }],
    });
    await f.service.watch("p", () => {});
    pauseCallback = true;
    await installed.records.commit({
      operationId: "change",
      edits: [{ id: "a", kind: "skill", set: { "/description": "Changed" } }],
    });
    await callbackEntered.promise;
    paused = pauseAssets(f);
    const pending = f.service.list("p");
    const failed = pending.catch((error: unknown) => error);
    await paused.entered;
    let closed = false;
    const closing = f.service.close().then(() => {
      closed = true;
    });
    expect(await failed).toBeInstanceOf(StaleRecordSkill);
    expect(paused.cancelled).toBe(true);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(closed).toBe(false);
    callbackRelease.resolve();
    await closing;
    expect(closed).toBe(true);
  } finally {
    callbackRelease.resolve();
    paused?.release();
    paused?.restore();
    await f.close();
  }
});

test("workspace provisioning restarts a full skill read if the runtime refreshes mid-stream", async () => {
  const f = await skillCatalogFixture();
  let paused: ReturnType<typeof pauseAssets> | undefined;
  try {
    const installed = await f.install("skills", ["records"]);
    const asset = await f.state.records
      .forAssets({ projectId: "p", ownerId: "example.skills" })
      .stage({ operationId: "file", source: new Blob(["# Workspace skill"]) });
    await installed.records.commit({
      operationId: "seed",
      edits: [{ id: "a", kind: "skill", replace: { ...skill("asset"), files: { "SKILL.md": { $asset: asset } } } }],
    });
    paused = pauseAssets(f);
    const pending = f.service.list("p");
    await paused.entered;
    paused.restore();
    f.catalog.invalidate({ projectId: "p", reason: "runtime_refresh" });
    const items = await pending;
    expect(paused.cancelled).toBe(true);
    expect(items.map((item) => item.name)).toEqual(["asset"]);
    expect(items[0]!.files[0]!.content).toBe("# Workspace skill");
  } finally {
    paused?.release();
    paused?.restore();
    await f.close();
  }
});
