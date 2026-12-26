import { expect, spyOn, test } from "bun:test";
import { streamPersonalSession } from "../../../features/sessions/endpoints/stream-personal-session";
import { recordModelError } from "../../records/read-model-inputs";
import { historyItemId } from "./identity";
import { createRecordsHistory } from "./records-history";
import { sessionReadsFixture } from "./session-reads.fixture";
import { workspacePrincipal } from "./workspace-reads.fixture";

const setup = async () => {
  const f = await sessionReadsFixture();
  const { base } = f;
  const errors: unknown[] = [];
  const service = createRecordsHistory({
    manager: base.state.manager,
    identity: base.identity,
    eventBus: base.eventBus,
    storageRoot: base.home,
    projectWork: base.work,
    onError: (error) => errors.push(error),
  });
  const controller = new AbortController();
  const attach = () => service.attachRecords({ projectId: "p", owner: workspacePrincipal, signal: controller.signal });
  return {
    f,
    base,
    service,
    attach,
    controller,
    close: async () => {
      controller.abort();
      await service.close();
      await f.close();
      expect(errors).toEqual([]);
    },
  };
};

test("a private history feed publishes changes and removals only for its own account and project", async () => {
  const { base, service, attach, controller, close } = await setup();
  const events: string[] = [];
  const stop = base.eventBus.subscribe((event) => {
    if (event.table === "workspaces") events.push((event.data as { id: string }).id);
  });
  try {
    await base.snapshot("remote");
    await base.snapshot("local", { device: "receiver" });
    const changed = Promise.withResolvers<void>();
    const unsubscribe = service.watchVisibleIndex("p", () => changed.resolve());
    const feed = attach();
    await changed.promise;
    expect(events).toEqual(["remote"]);
    unsubscribe();
    const update = Promise.withResolvers<void>();
    const end = service.watchVisibleIndex("p", () => update.resolve());
    await base.snapshot("unrelated", { project: "q" });
    await base.snapshot("foreign", { principal: { ...workspacePrincipal, accountId: "bob" } });
    const next = await base.snapshot("next");
    await update.promise;
    expect(events).toEqual(["remote", "next"]);
    end();
    const removed = Promise.withResolvers<void>();
    const stopRemove = service.watchVisibleIndex("p", () => removed.resolve());
    await next.put({ ...next.value, row: { ...next.value.row, deleted_at: new Date().toISOString() } });
    await removed.promise;
    expect(events).toEqual(["remote", "next", "next"]);
    stopRemove();
    controller.abort();
    await feed.close();
    const after = events.slice();
    await base.snapshot("late");
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(events).toEqual(after);
  } finally {
    stop();
    await close();
  }
});

test("account transition while a remote history feed is open cannot publish the new user's rows", async () => {
  const { base, service, attach, close } = await setup();
  const seen: string[] = [];
  const stop = base.eventBus.subscribe((e) => {
    if (e.table === "workspaces") seen.push((e.data as { id: string }).id);
  });
  try {
    await base.snapshot("old");
    const changed = Promise.withResolvers<void>();
    const unsubscribe = service.watchVisibleIndex("p", () => changed.resolve());
    const feed = attach();
    await changed.promise;
    unsubscribe();
    const held = base.holdStatus("bob");
    held.release();
    await base.identity.read();
    await base.snapshot("new", { principal: { ...workspacePrincipal, accountId: "bob" } });
    await base.snapshot("late");
    await new Promise<void>((resolve) => setImmediate(resolve));
    await feed.close();
    expect(seen).toContain("old");
    expect(seen).not.toContain("new");
    expect(seen).not.toContain("late");
  } finally {
    stop();
    await close();
  }
});

test("an active session stream replaces a saved checkpoint and stops when the principal changes", async () => {
  const { f, base, service, attach, close } = await setup();
  const abort = new AbortController();
  try {
    const first = await f.checkpoint("first", [{ id: "first", role: "user", parts: [] }]);
    const last = await f.checkpoint("last", [{ id: "last", role: "user", parts: [] }]);
    const source = await f.session("first-source", { fileId: first.id });
    const other = await f.session("last-source", { fileId: last.id });
    const publish = (value: typeof source.value) =>
      source.records.commit({
        operationId: crypto.randomUUID(),
        edits: [
          {
            id: historyItemId("session", "sender", "remote"),
            kind: "history-session",
            replace: { ...value, entityId: "remote", row: { ...value.row, id: "remote", status: "in_progress" } },
          },
        ],
      });
    await publish(source.value);
    const feed = attach();
    const initial = Promise.withResolvers<void>();
    const updated = Promise.withResolvers<void>();
    const stream = streamPersonalSession(
      "remote",
      { personalHistoryService: service, eventBus: base.eventBus, sessionService: base.state.app.sessionsDBService },
      {
        get aborted() {
          return abort.signal.aborted;
        },
        onAbort: (fn) => abort.signal.addEventListener("abort", fn),
        sleep: async () => new Promise<void>(() => {}),
        async write(event, data) {
          if (event !== "patch" || !data || typeof data !== "object" || !("path" in data) || data.path !== "/messages")
            return;
          if (JSON.stringify(data).includes('"first"')) initial.resolve();
          if (JSON.stringify(data).includes('"last"')) updated.resolve();
        },
      },
      { projectId: "p" },
    );
    try {
      await initial.promise;
      await publish(other.value);
      await updated.promise;
      const held = base.holdStatus("bob");
      held.release();
      await base.identity.read();
      expect(await stream).toBe(true);
    } finally {
      abort.abort();
      await stream;
      await feed.close();
    }
  } finally {
    await close();
  }
});

test("watching one transcript ignores unrelated sessions, other devices and workspace churn", async () => {
  const { base, f, service, attach, close } = await setup();
  try {
    const { records, sessionId } = await f.session("selected");
    const feed = attach();
    let updates = 0;
    const stop = service.watchCheckpoints(
      "p",
      () => {
        updates++;
      },
      () => {},
      "selected",
      "sender",
    );
    try {
      const ready = Promise.withResolvers<void>();
      const end = service.watchVisibleIndex("p", () => ready.resolve());
      await base.snapshot("unrelated");
      await f.session("unrelated");
      await ready.promise;
      end();
      expect(updates).toBe(0);
      await records.commit({
        operationId: "change",
        edits: [{ id: sessionId, kind: "history-session", set: { "/row/title": "updated" } }],
      });
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(updates).toBe(1);
    } finally {
      stop();
      await feed.close();
    }
  } finally {
    await close();
  }
});

test("a completed SQLite stream sends a replacement checkpoint committed during its final write at the same timestamp", async () => {
  const { f, base, service, attach, close } = await setup();
  try {
    const first = await f.checkpoint("first", [{ id: "earlier", role: "user", parts: [] }]);
    const last = await f.checkpoint("last", [{ id: "final", role: "assistant", parts: [] }]);
    const source = await f.session("first-source", { fileId: first.id });
    const other = await f.session("last-source", { fileId: last.id });
    const publish = (next: typeof source.value, revision: number) =>
      source.records.commit({
        operationId: crypto.randomUUID(),
        edits: [
          {
            id: historyItemId("session", "sender", "remote"),
            kind: "history-session",
            replace: {
              ...source.value,
              revision,
              entityId: "remote",
              transcript: next.transcript,
              row: {
                ...source.value.row,
                id: "remote",
                status: "completed",
                session_file_id: next.row.session_file_id,
              },
            },
          },
        ],
      });
    await publish(source.value, 1);
    const feed = attach();
    const seen: string[] = [];
    let terminal: unknown;
    try {
      const handled = await streamPersonalSession(
        "remote",
        { personalHistoryService: service, eventBus: base.eventBus, sessionService: base.state.app.sessionsDBService },
        {
          aborted: false,
          onAbort() {},
          async sleep() {
            throw new Error("Committed checkpoint was missed");
          },
          async write(event, data) {
            if (event === "end") terminal = data;
            if (event !== "patch") return;
            const patch = data as { path: string; value: { id: string }[] };
            if (patch.path !== "/messages") return;
            seen.push(patch.value[0]!.id);
            if (seen.length === 2) await publish(other.value, 2);
          },
        },
      );
      expect(handled).toBe(true);
      expect(terminal).toEqual({ status: "completed" });
      expect(seen).toEqual(["earlier", "earlier", "final"]);
    } finally {
      await feed.close();
    }
  } finally {
    await close();
  }
});

test("a session listing discards its partial page if a remote edit arrives during projection", async () => {
  const { f, base, service, close } = await setup();
  try {
    const { records, sessionId } = await f.session("moving");
    const history = base.state.manager.core.history;
    const anchors = history.readHistoryAnchors;
    let reads = 0;
    history.readHistoryAnchors = async (...args) => {
      if (++reads === 1)
        await records.commit({
          operationId: "incoming-title",
          edits: [{ id: sessionId, kind: "history-session", set: { "/row/title": "updated" } }],
        });
      return anchors(...args);
    };
    expect((await service.querySessions("p")).rows).toMatchObject([{ id: "moving", title: "updated" }]);
    expect(reads).toBe(2);
  } finally {
    await close();
  }
});

test.each(["continuous edits", "identity change"])("a session listing stops on %s", async (reason) => {
  const { f, base, service, close } = await setup();
  try {
    const { records, sessionId } = await f.session("moving");
    const history = base.state.manager.core.history;
    const anchors = history.readHistoryAnchors;
    let reads = 0;
    history.readHistoryAnchors = async (...args) => {
      reads++;
      if (reason === "identity change") {
        base.holdStatus("bob").release();
        throw recordModelError("model_read_stale");
      }
      await records.commit({
        operationId: `incoming-${reads}`,
        edits: [{ id: sessionId, kind: "history-session", set: { "/row/title": `updated-${reads}` } }],
      });
      return anchors(...args);
    };
    await expect(service.querySessions("p")).rejects.toThrow("model_read_stale");
    expect(reads).toBe(reason === "identity change" ? 1 : 2);
  } finally {
    await close();
  }
});

test("a workspace listing reselects if a remote change arrives during projection", async () => {
  const { base, service, close } = await setup();
  try {
    const workspace = await base.snapshot("remote");
    const history = base.state.manager.core.history;
    const anchors = history.readHistoryAnchors;
    let reads = 0;
    history.readHistoryAnchors = async (...args) => {
      if (++reads === 1) await workspace.put({ ...workspace.value, row: { ...workspace.value.row, name: "updated" } });
      return anchors(...args);
    };
    expect((await service.queryWorkspaces("p")).rows).toMatchObject([{ id: "remote", name: "updated" }]);
    expect(reads).toBe(2);
  } finally {
    await close();
  }
});

test.each([
  "unchanged",
  "account",
  "device",
  "logout",
  "repeated",
])("a workspace projection interrupted by a membership refresh only reselects for the same principal (%s)", async (change) => {
  const { base, service, close } = await setup();
  const records = base.state.manager.records;
  const original = records.forReadModels.bind(records);
  let projections = 0;
  const spy = spyOn(records, "forReadModels").mockImplementation((owner) => {
    const models = original(owner);
    return {
      ...models,
      async project(...args) {
        const page = await models.project(...args);
        if (++projections === 1 || change === "repeated") {
          const account = change === "account" ? "bob" : "alice";
          base
            .holdStatus(change === "logout" ? null : account, change === "device" ? "replacement" : "receiver")
            .release();
        }
        return page;
      },
    };
  });
  try {
    await base.snapshot("remote");
    const page = service.queryWorkspaces("p");
    if (change === "unchanged") expect((await page).rows).toMatchObject([{ id: "remote" }]);
    else await expect(page).rejects.toThrow("model_read_stale");
    expect(projections).toBe(change === "unchanged" || change === "repeated" ? 2 : 1);
  } finally {
    spy.mockRestore();
    await close();
  }
});

test("an unpinned listing prepares again if an incoming edit invalidates its model before selection", async () => {
  const { f, base, service, close } = await setup();
  const records = base.state.manager.records;
  const original = records.forReadModels.bind(records);
  const spy = spyOn(records, "forReadModels").mockImplementationOnce((owner) => ({
    ...original(owner),
    select: async () => Promise.reject(recordModelError("model_not_ready")),
  }));
  try {
    await f.session("moving");
    expect((await service.querySessions("p")).rows).toMatchObject([{ id: "moving" }]);
  } finally {
    spy.mockRestore();
    await close();
  }
});
