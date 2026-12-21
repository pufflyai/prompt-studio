import { expect, test } from "bun:test";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import {
  createInvocationScope,
  type HostCommandRunnerEnvironment,
  type RecordsCommandRunnerEnvironment,
} from "pst-extensions";
import { createAppRecordsBindings } from "../../../app-records-bindings";
import { createSqliteRecordsFixture } from "../../../test-utils/sqlite-records.fixture";
import { createWorkspaceContextFixture } from "../workspace-context.test-fixture";
import { createCommandEnvironment } from "./index";
import { createRecordsStorageApi } from "./records-storage";

const requireRecords = (environment: HostCommandRunnerEnvironment): RecordsCommandRunnerEnvironment => {
  if (environment.extensionApiMode?.storage !== "records") throw new Error("Records mode required");
  return environment as RecordsCommandRunnerEnvironment;
};

const setup = async () => {
  const local = createSqliteRecordsFixture();
  const host = await createWorkspaceContextFixture();
  local.local.projects.create({ id: "project-1", name: "Project" });
  await local.records.registerKinds({
    projectId: "project-1",
    ownerId: "example.context",
    kinds: { task: { indexes: [{ orderBy: ["title"] }], refs: "links" } },
  });
  const bind = () =>
    Object.assign(host.deps, createAppRecordsBindings({ records: local.records, core: local.core }), {
      extensionApiMode: recordsExtensionApi,
      extensionRuntimeCatalog: {
        get: async () => ({
          project: { shorthand: "TK" },
          runtime: {
            resourceKinds: [{ extensionId: "example.context", localId: "ticket", contribution: { prefix: "TK" } }],
          },
        }),
      },
    });
  bind();
  const environment = (resourceLinksReadOnly = false) =>
    createCommandEnvironment(host.deps, [host.source] as never, {
      project: { id: "project-1", name: "Project", shorthand: "TK" },
      projectId: "project-1",
      extensionId: "example.context",
      name: "context",
      runId: "stable-run",
      resourceLinksReadOnly,
    });
  return {
    local,
    deps: host.deps,
    environment,
    bind,
    async close() {
      await host.cleanup();
      await local.close();
    },
  };
};

test("the Records provider exposes owner-bound records and atomic initial resource creation", async () => {
  const f = await setup();
  try {
    const env = requireRecords(f.environment());
    expect(env.extensionApiMode).toEqual(recordsExtensionApi);
    expect("scope" in env.storage).toBe(false);
    expect(env.storage.records.projectId).toBe("project-1");
    expect(await env.storage.records.canMigrate()).toBe(true);
    expect("record" in env.activity).toBe(false);
    expect("listActivity" in env.sessions).toBe(false);
    if (env.extensionApiMode?.storage !== "records") throw new Error("Records mode required");
    const request = {
      operationId: "create-ticket",
      kind: "ticket",
      record: { kind: "task", value: { title: "First" } },
    };
    const identity = await env.resources.allocate(request);
    expect(identity.shorthand).toBe("TK-1");
    expect((await env.storage.records.get(identity.id))?.value).toEqual({ title: "First" });
    const derived = env.storage.records.ids.derive("child");
    await f.local.restart();
    f.bind();
    const reopened = requireRecords(f.environment());
    if (reopened.extensionApiMode?.storage !== "records") throw new Error("Records mode required");
    expect(reopened.storage.records.ids.derive("child")).toBe(derived);
    expect(await reopened.resources.allocate(request)).toEqual(identity);
    await expect(
      reopened.resources.allocate({ ...request, record: { kind: "task", value: { title: "Changed" } } }),
    ).rejects.toThrow("operation_id_reused");
  } finally {
    await f.close();
  }
});

test("resource allocation forwards only declared data and the captured host owner", async () => {
  const f = await setup();
  try {
    const numbers = f.deps.resourceNumberRecords!;
    const ownerFields = ["projectId", "extensionId", "signal", "prefix"];
    const check = (request: { projectId: string; extensionId: string; signal?: AbortSignal }, fields: string[]) => {
      expect(request.projectId).toBe("project-1");
      expect(request.extensionId).toBe("example.context");
      expect(request.signal).toBeUndefined();
      expect(Object.keys(request).sort()).toEqual([...ownerFields, ...fields].sort());
    };
    f.deps.resourceNumberRecords = {
      ...numbers,
      async allocate(request) {
        check(request, ["kind", "operationId", "record", "id", "idPrefix"]);
        return numbers.allocate(request);
      },
      async allocateMany(request) {
        check(request, ["kind", "operationId", "records"]);
        return numbers.allocateMany(request);
      },
    };
    const env = requireRecords(f.environment());
    const single = {
      kind: "ticket",
      operationId: "bound-one",
      id: "one",
      record: { kind: "task", value: { title: "One" } },
      ignored: "not a host field",
    };
    expect((await env.resources.allocate(single)).id).toBe("one");
    const many = {
      kind: "ticket",
      operationId: "bound-many",
      records: [{ id: "two", record: { kind: "task", value: { title: "Two" } } }],
      ignored: "not a host field",
    };
    expect((await env.resources.allocateMany(many)).map((row) => row.id)).toEqual(["two"]);
    expect((await env.storage.records.getMany(["one", "two"])).map((row) => row?.value.title)).toEqual(["One", "Two"]);
  } finally {
    await f.close();
  }
});

test("Records invocation storage owns watch cancellation and does not create legacy storage", async () => {
  const f = await setup();
  try {
    const env = requireRecords(f.environment());
    if (env.extensionApiMode?.storage !== "records") throw new Error("Records mode required");
    const scope = createInvocationScope({ logger: { info() {}, warn() {}, error() {} } });
    const scoped = env.withScope(scope);
    const seen: string[][] = [];
    const observed = Promise.withResolvers<void>();
    scoped.storage.records.watch({ kind: "task", limit: 10 }, (event) => {
      seen.push(event.rows.map((row) => row.id));
      if (event.rows.some((row) => row.id === "one")) observed.resolve();
    });
    await scoped.storage.records.commit({
      operationId: "one",
      edits: [{ id: "one", kind: "task", replace: { title: "One" } }],
    });
    await observed.promise;
    expect(seen.at(-1)).toEqual(["one"]);
    const count = seen.length;
    await scope.close();
    await env.storage.records.commit({
      operationId: "two",
      edits: [{ id: "two", kind: "task", replace: { title: "Two" } }],
    });
    expect(seen.length).toBe(count);
  } finally {
    await f.close();
  }
});

test("anchor validator Records writes preserve refs while allowing independent fields", async () => {
  const f = await setup();
  try {
    const normal = requireRecords(f.environment()).storage.records;
    await normal.commit({
      operationId: "seed",
      edits: [{ id: "one", kind: "task", replace: { title: "One", links: { "context:other": true } } }],
    });
    const restricted = requireRecords(f.environment(true));
    await restricted.storage.records.commit({
      operationId: "title",
      edits: [{ id: "one", kind: "task", set: { "/title": "Updated" } }],
    });
    await expect(
      restricted.storage.records.commit({
        operationId: "erase-links",
        edits: [
          { id: "one", kind: "task", replace: { title: "Lost" } },
          { id: "extra", kind: "task", replace: { title: "Extra" } },
        ],
      }),
    ).rejects.toThrow("cannot mutate resource links");
    expect((await normal.get("one"))?.value.title).toBe("Updated");
    expect(await normal.get("extra")).toBeUndefined();
    await expect(
      restricted.resources.allocate({
        operationId: "blocked-create",
        kind: "ticket",
        record: { kind: "task", value: { title: "Blocked" } },
      }),
    ).rejects.toThrow("cannot create resources");
  } finally {
    await f.close();
  }
});

test("cleanup can prove a ticket was deleted across restart without mistaking missing records for deletions", async () => {
  const f = await setup();
  try {
    const { records } = requireRecords(f.environment()).storage;

    expect(await records.deletion("ticket")).toBeUndefined();
    await records.commit({
      operationId: "add",
      edits: [{ kind: "task", id: "ticket", replace: { title: "Example" } }],
    });
    expect(await records.deletion("ticket")).toBeUndefined();
    await records.commit({ operationId: "remove", edits: [{ kind: "task", id: "ticket", delete: true }] });
    expect(await records.get("ticket")).toBeUndefined();
    expect(await records.deletion("ticket")).toBe("deleted");
    expect(await records.deletion("unknown")).toBeUndefined();

    await f.local.restart();
    f.bind();
    expect(await requireRecords(f.environment()).storage.records.deletion("ticket")).toBe("deleted");
    const owner = { projectId: "project-1", ownerId: "example.other" };
    await f.local.records.registerKinds({ ...owner, kinds: { task: {} } });
    expect(await f.local.records.forOwner(owner).deletion("ticket")).toBeUndefined();
  } finally {
    await f.close();
  }
});

test("session actions take their request from the invocation scope and never accept a caller-supplied target", async () => {
  const f = await setup();
  const scope = createInvocationScope({ logger: { info() {}, warn() {}, error() {} } });
  try {
    const recorded: unknown[] = [];
    f.deps.activityEventsService = {
      appendSessionEvent(event) {
        recorded.push(event);
      },
      lastSessionExit: () => null,
      recentSessionActions: () => [],
    };
    const env = requireRecords(f.environment());
    const note = { kind: "moved", summary: "Moved a ticket", requestId: "foreign", sessionId: "foreign" };
    await expect(env.sessions.actions!.record(note)).rejects.toThrow("verified");
    const verified = env.withScope(scope, {
      version: 1,
      projectId: "project-1",
      deviceId: "device",
      subject: { kind: "session-request", sessionId: "local", requestId: "local:1", deviceId: "device" },
    });
    await verified.sessions.actions!.record(note);
    expect(recorded).toEqual([
      {
        projectId: "project-1",
        resourceId: "local",
        resourceType: "session",
        eventType: "session_action",
        summary: "Moved a ticket",
        payload: { kind: "moved", extensionId: "example.context", requestId: "local:1" },
      },
    ]);
  } finally {
    await scope.close();
    await f.close();
  }
});

test("a worker can stream a staged asset without transferring the entire Blob to the host", async () => {
  const f = await setup();
  try {
    const { assets } = requireRecords(f.environment()).storage;
    const text = "📝".repeat(300000);
    const file = new Blob([text], { type: "text/plain" });
    const reader = {
      size: file.size,
      type: file.type,
      stream: () => file.stream(),
      slice: (offset: number) => ({ stream: () => file.slice(offset).stream() }),
    };
    // Only these methods cross the backend process boundary after it has validated the Blob.
    const stage = (source: unknown) => assets.stage({ operationId: "worker-bytes", source: source as Blob });
    await expect(stage({ ...reader, slice: undefined })).rejects.toThrow();
    const ref = await stage(reader);
    expect(ref.byteLength).toBe(file.size);
    await assets.verifyComplete([ref]);
    expect(await new Response(await assets.read(ref)).text()).toBe(text);
  } finally {
    await f.close();
  }
});

test("a write flood cannot queue publication checks ahead of Records admission", async () => {
  const f = await setup();
  const gate = Promise.withResolvers<void>();
  let checks = 0;
  let active = true;
  try {
    const { files } = requireRecords(f.environment()).storage;
    const port = (runId: string) =>
      createRecordsStorageApi({
        projectId: "project-1",
        extensionId: "example.context",
        runId,
        files,
        records: f.local.records,
        access: {
          async write() {
            checks++;
            await gate.promise;
            if (!active) throw new Error("superseded");
          },
          migrate: async () => false,
        },
      }).records;
    const request = (i: number) => ({
      operationId: `job-${i}`,
      edits: [{ kind: "task", id: String(i), replace: { title: "ok" } }],
    });
    const pending = Promise.allSettled(Array.from({ length: 32 }, (_, i) => port(String(i)).commit(request(i))));
    const accepted = checks;
    const current = port("current");
    expect(await current.get("0")).toBeUndefined();
    active = false;
    gate.resolve();
    const results = await pending;
    expect(accepted).toBe(8);
    expect(checks).toBe(accepted);
    expect(
      results.filter((result) => result.status === "rejected" && result.reason.code === "records_busy"),
    ).toHaveLength(24);
    expect(
      results.filter((result) => result.status === "rejected" && result.reason.message === "superseded"),
    ).toHaveLength(8);
    expect(await current.count({ kind: "task" })).toBe(0);
    active = true;
    await current.commit(request(0));
    expect((await current.get("0"))?.value.title).toBe("ok");
    expect(checks).toBe(9);
  } finally {
    gate.resolve();
    await f.close();
  }
});
