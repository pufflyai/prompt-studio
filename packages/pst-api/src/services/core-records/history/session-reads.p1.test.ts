import { Database } from "bun:sqlite";
import { expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { requestHash } from "../../records/identity";
import { historyItemId } from "./identity";
import { sessionReadsFixture } from "./session-reads.fixture";
import { traceWorkspaceQueries } from "./workspace-reads.fixture";

test("the actual session reader exposes a published DTO and read-only queue on the same source device", async () => {
  const f = await sessionReadsFixture();
  try {
    const source = await f.session("session", { queued: true, workspaceId: "template" });
    expect(source.value.row.workspace_id).toBe("template");
    const reader = f.reader();
    expect(await reader.getSession("session", "p")).toMatchObject({
      id: "session",
      workspace_id: "template",
      usage_json: null,
      device: { ownerId: "alice", id: "sender" },
    });
    expect(await reader.queuedMessages("session", "p")).toMatchObject({
      messages: [{ parts: [{ type: "text", text: "First preview" }] }],
      queue: { readOnly: true, steeringAvailable: false, requests: [{ model: "model" }] },
    });
    expect(f.base.runtimeReads).toBe(0);
    expect(f.base.nativeWatches).toBe(1);
  } finally {
    await f.close();
  }
});

test("point reads preserve the actual checkpoint file identity without fetching or line-parsing its JSON", async () => {
  const f = await sessionReadsFixture();
  try {
    const file = await f.checkpoint("checkpoint");
    const source = await f.session("session", { fileId: file.id, queued: true });
    expect(source.value.transcript?.sha256).toBe(file.hash!);
    const assets = spyOn(f.base.state.manager.records, "forAssets");
    try {
      const reader = f.reader();
      expect(await reader.getSession("session", "p")).toMatchObject({ session_file_id: file.id });
      expect(await reader.queuedMessages("session", "p")).toMatchObject({ queue: { readOnly: true } });
      expect(assets).not.toHaveBeenCalled();
    } finally {
      assets.mockRestore();
    }
  } finally {
    await f.close();
  }
});

test("same-entity remote sources have no new winner policy and queues follow the selected device", async () => {
  const f = await sessionReadsFixture();
  try {
    await f.session("session", { queued: true, deviceId: "sender-a" });
    const first = f.base.state.local.queue.listPending("session")[0]!;
    f.base.state.local.queue.updatePending(first.queue_position, { prompt: "Second device" }, first.revision);
    await f.publish("sender-b");
    const reader = f.reader();
    const selected = await reader.getSession("session", "p");
    expect(["sender-a", "sender-b"]).toContain(selected?.device.id ?? "");
    const preview = await reader.queuedMessages("session", "p");
    const expected = selected?.device.id === "sender-a" ? "First preview" : "Second device";
    expect(preview?.messages[0]?.parts).toEqual([{ type: "text", text: expected }]);
  } finally {
    await f.close();
  }
});

test("actual session and queue plans seek exact metadata ranges before selected-only private file hydration", async () => {
  const f = await sessionReadsFixture();
  try {
    const source = await f.session("session", { queued: true });
    await f.reader().queuedMessages("session", "p");
    await f.reopen();
    const trace = traceWorkspaceQueries();
    const files = spyOn(fs, "openSync");
    try {
      expect(await f.reader().queuedMessages("session", "p")).toMatchObject({
        messages: [{ parts: [{ text: "First preview" }] }],
      });
      expect(files.mock.calls.filter(([path]) => typeof path === "string" && path.endsWith(".value"))).toHaveLength(2);
    } finally {
      files.mockRestore();
      trace.close();
    }
    expect(trace.traces).toHaveLength(2);
    const db = new Database(f.base.recordFile(), { readonly: true });
    try {
      const proof = trace.traces.map(({ sql, bindings }, index) => {
        const eqp = db.query(`EXPLAIN QUERY PLAN ${sql}`).all(...bindings) as { detail: string }[];
        const vm = db.query(`EXPLAIN ${sql}`).all(...bindings) as {
          addr: number;
          opcode: string;
          p1: number;
          p2: number;
          p3: number;
          p4: string | null;
        }[];
        const plan = eqp.map((row) => row.detail).join("\n");
        expect(plan).toMatch(/SEARCH rm_rows_[a-f0-9]+ USING INDEX rm_index_/);
        expect(plan).not.toContain("USE TEMP B-TREE");
        const table = /FROM (rm_rows_[a-f0-9]+)/.exec(sql)![1]!;
        const catalog = db.query("SELECT name,type,rootpage,sql FROM sqlite_master WHERE tbl_name=?").all(table) as {
          name: string;
          type: string;
          rootpage: number;
          sql: string;
        }[];
        const chosen = catalog.find((row) => row.name === /USING INDEX (\w+)/.exec(plan)![1])!;
        const prefix = [...chosen.sql.matchAll(/\$\."h"\."([^"]+)"/g)].map((match) => match[1]);
        const expected = ["entityId", "projectId", "snapshotAvailable", ...(index ? ["sourceDevice"] : []), "userId"];
        expect(prefix.slice(0, expected.length)).toEqual(expected);
        expect(chosen.sql).not.toContain('$."v"."snapshot"');
        const seek = vm.find((row) => row.opcode === "SeekGE")!;
        expect(Number(seek.p4)).toBe(index ? 5 : 4);
        const device = vm.find((row) => row.opcode === "Variable" && row.p1 === 5)!;
        expect(bindings[4]).toBe(requestHash(index ? source.deviceId : "receiver"));
        if (index) {
          expect(sql).not.toContain("<>");
          expect(device.p2).toBe(seek.p3 + 3);
        } else {
          expect(sql).toMatch(/sourceDevice.*<> \?/);
          const residual = vm.find((row) => ["Eq", "Ne"].includes(row.opcode) && [row.p1, row.p3].includes(device.p2))!;
          const cursor = vm.find((row) => row.opcode === "OpenRead" && row.p2 === chosen.rootpage)!.p1;
          expect(
            vm.find(
              (row) => row.opcode === "Column" && row.p1 === cursor && [residual.p1, residual.p3].includes(row.p3),
            ),
          ).toBeDefined();
          const tableCursor = vm.find(
            (row) => row.opcode === "OpenRead" && row.p2 === catalog.find((row) => row.type === "table")!.rootpage,
          )!.p1;
          const firstData = vm.find((row) => row.opcode === "Column" && row.p1 === tableCursor && row.p2 === 2)!;
          expect(residual.addr).toBeLessThan(firstData.addr);
        }
        return { sql, bindings, eqp, indexSql: chosen.sql, vm, selectedValueFiles: 1 };
      });
      console.log("SESSION_QUEUE_QUERY_PROOF", JSON.stringify(proof));
    } finally {
      db.close();
    }
  } finally {
    await f.close();
  }
});

test("point reads preserve explicit null, archived status and the latest published workspace association", async () => {
  const f = await sessionReadsFixture();
  try {
    await f.session();
    const reader = f.reader();
    expect(await reader.getSession("session", "p")).toMatchObject({
      workspace_id: null,
      change_positions: null,
      usage_json: null,
    });
    await f.base.state.app.workspacesDBService.createStandalone({ id: "second", project_id: "p", name: "Second" });
    await f.base.state.app.workspaceSessionsDBService.link("second", "session");
    f.base.state.local.sessions.archive("session");
    f.base.state.local.sessions.updateStatus("session", "completed");
    await f.publish();
    expect(await reader.getSession("session", "p")).toMatchObject({
      workspace_id: "second",
      archived: true,
      status: "completed",
    });
    expect(await reader.getSession("session", "unrelated")).toBeNull();
  } finally {
    await f.close();
  }
});

test.each([
  "workspace_id",
  "workspaceId",
  "transcript",
  "usage_json",
] as const)("incompatible selected %s is an error, never a default session", async (field) => {
  const f = await sessionReadsFixture();
  try {
    const source = await f.session();
    const path = field === "workspace_id" || field === "usage_json" ? `/row/${field}` : `/${field}`;
    await source.records.commit({
      operationId: crypto.randomUUID(),
      edits: [
        {
          id: source.sessionId,
          kind: "history-session",
          ...(field === "usage_json" ? { set: { [path]: "invalid" } } : { unset: [path] }),
        },
      ],
    });
    await expect(f.reader().getSession("session", "p")).rejects.toThrow();
  } finally {
    await f.close();
  }
});

test("missing usage is the deliberate nullable exposure rule, without weakening required workspace data", async () => {
  const f = await sessionReadsFixture();
  try {
    const source = await f.session();
    await source.records.commit({
      operationId: crypto.randomUUID(),
      edits: [{ id: source.sessionId, kind: "history-session", unset: ["/row/usage_json"] }],
    });
    expect((await f.reader().getSession("session", "p"))?.usage_json).toBeNull();
  } finally {
    await f.close();
  }
});

test("a mismatched source workspace association cannot be silently replaced or inferred from another row", async () => {
  const f = await sessionReadsFixture();
  try {
    const source = await f.session();
    await source.records.commit({
      operationId: crypto.randomUUID(),
      edits: [
        {
          id: source.sessionId,
          kind: "history-session",
          set: { "/workspaceId": "template" },
        },
      ],
    });
    await expect(f.reader().getSession("session", "p")).rejects.toThrow("History session does not match its source");
  } finally {
    await f.close();
  }
});

test("signed-out restart and a later account read preserve the original permanent session source", async () => {
  const f = await sessionReadsFixture();
  try {
    const source = await f.session("session", { queued: true });
    const signedOut = f.base.holdStatus(null);
    await signedOut.entered;
    signedOut.release();
    await f.base.identity.read();
    expect(await f.reader().getSession("session", "p")).toBeNull();
    await f.reopen();
    const bob = f.base.holdStatus("bob");
    await bob.entered;
    bob.release();
    await f.base.identity.read();
    expect(await f.reader().queuedMessages("session", "p")).toBeNull();
    expect((await f.base.state.manager.records.forOwner(f.base.owner()).get(source.sessionId))?.value.entityId).toBe(
      "session",
    );
    const alice = f.base.holdStatus("alice");
    await alice.entered;
    alice.release();
    await f.base.identity.read();
    expect(await f.reader().getSession("session", "p")).toMatchObject({ id: "session" });
  } finally {
    await f.close();
  }
});

test("no eligible remote session is null while missing, drained and tombstoned queues remain read-only empty", async () => {
  const f = await sessionReadsFixture();
  try {
    const source = await f.session();
    const reader = f.reader();
    expect(await reader.queuedMessages("missing", "p")).toBeNull();
    expect(await reader.queuedMessages("session", "p")).toMatchObject({
      messages: [],
      queue: { readOnly: true, requests: [] },
    });
    await source.records.commit({
      operationId: crypto.randomUUID(),
      edits: [{ id: source.queueId, kind: "history-queue", delete: true }],
    });
    expect(await reader.queuedMessages("session", "p")).toMatchObject({ messages: [], queue: { requests: [] } });
    const otherQueue = historyItemId("queue", "other-device", "session");
    await source.records.commit({
      operationId: crypto.randomUUID(),
      edits: [
        {
          id: otherQueue,
          kind: "history-queue",
          replace: {
            ...source.queue,
            deviceId: "other-device",
            requests: [{ queuePosition: 1, revision: "other", prompt: "Other queue", model: null }],
          },
        },
      ],
    });
    expect(await reader.queuedMessages("session", "p")).toMatchObject({ messages: [] });
    await f.session("local", { deviceId: "receiver", queued: true });
    expect(await reader.getSession("local", "p")).toBeNull();
    expect(await reader.queuedMessages("local", "p")).toBeNull();
  } finally {
    await f.close();
  }
});

test("queue previews preserve published order and only their existing explicit compatibility catches", async () => {
  const f = await sessionReadsFixture();
  try {
    const source = await f.session("session", { queued: true });
    f.base.state.local.queue.create({ session_id: "session", prompt: "Second preview", request_kind: "follow_up" });
    await f.publish();
    const reader = f.reader();
    const preview = await reader.queuedMessages("session", "p");
    expect(preview?.messages.map((message) => message.parts)).toEqual([
      [{ type: "text", text: "First preview" }],
      [{ type: "text", text: "Second preview" }],
    ]);
    expect(preview?.queue?.requests.map((request) => request.queuePosition)).toEqual(
      [...preview!.queue!.requests.map((request) => request.queuePosition)].sort((a, b) => a - b),
    );
    await source.records.commit({
      operationId: crypto.randomUUID(),
      edits: [
        {
          id: source.queueId,
          kind: "history-queue",
          set: {
            "/requests": [{ queuePosition: 9, revision: "new", prompt: "Compatibility", model: 4 }],
          },
        },
      ],
    });
    expect((await reader.queuedMessages("session", "p"))?.queue?.requests[0]?.model).toBeNull();
    await source.records.commit({
      operationId: crypto.randomUUID(),
      edits: [{ id: source.queueId, kind: "history-queue", set: { "/requests": "unreadable preview" } }],
    });
    expect(await reader.queuedMessages("session", "p")).toMatchObject({ messages: [], queue: { requests: [] } });
  } finally {
    await f.close();
  }
});

test("unscoped session and queue lookup page actual offline projects without opening hidden projects", async () => {
  const f = await sessionReadsFixture();
  try {
    f.base.work.hide("p");
    for (let index = 0; index < 201; index++) {
      const id = `a${String(index).padStart(3, "0")}`;
      f.base.state.local.projects.create({ id, name: id });
      f.base.work.hide(id);
    }
    await f.session("remote", { projectId: "z-offline", queued: true });
    const reader = f.reader();
    expect(await reader.getSession("remote")).toMatchObject({ project_id: "z-offline" });
    expect(await reader.queuedMessages("remote")).toMatchObject({ messages: [{ parts: [{ text: "First preview" }] }] });
  } finally {
    await f.close();
  }
});
