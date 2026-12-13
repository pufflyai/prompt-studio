import { Database } from "bun:sqlite";
import { expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { traceWorkspaceQueries, workspaceReadsFixture } from "./workspace-reads.fixture";

test("the actual workspace reader uses the Core catalog without an extension runtime or another identity watch", async () => {
  const f = await workspaceReadsFixture();
  try {
    await f.snapshot("remote", { archived: true });
    const reader = f.reader();
    expect(await reader.getWorkspaceByShorthand("p", "WS1")).toMatchObject({
      id: "remote",
      archived: true,
      device: { ownerId: "alice", id: "sender" },
    });
    expect(await reader.getWorkspace("remote", "p")).toMatchObject({ id: "remote" });
    expect(f.runtimeReads).toBe(0);
    expect(f.nativeWatches).toBe(1);
  } finally {
    await f.close();
  }
});

test("ID lookup returns any eligible source while shorthand preserves uniqueness and its empty-input branch", async () => {
  const f = await workspaceReadsFixture();
  try {
    await f.snapshot("same", { device: "receiver" });
    await f.snapshot("same", { device: "sender-a" });
    await f.snapshot("same", { device: "sender-b" });
    const reader = f.reader();
    expect(["sender-a", "sender-b"]).toContain((await reader.getWorkspace("same", "p"))?.device?.id ?? "");
    expect(await reader.getWorkspaceByShorthand("p", "WS1")).toBeNull();
    expect(await reader.getWorkspaceByShorthand("p", "")).toBeNull();
    expect(await reader.getWorkspace("same", "other-project")).toBeNull();
  } finally {
    await f.close();
  }
});

test("body, remote device and branch-specific deletion eligibility precede the lookup window", async () => {
  const f = await workspaceReadsFixture();
  try {
    await f.snapshot("local", { device: "receiver" });
    const emptyDeleted = await f.snapshot("empty-deleted", { deletedAt: "", shorthand: "EMPTY" });
    await f.snapshot("deleted", { deletedAt: "removed" });
    const gone = await f.snapshot("tombstone");
    await gone.records.commit({
      operationId: crypto.randomUUID(),
      edits: [{ id: gone.recordId, kind: "history-workspace", delete: true }],
    });
    await emptyDeleted.records.commit({
      operationId: crypto.randomUUID(),
      edits: [
        {
          id: "anchor-only",
          kind: "history-workspace",
          replace: { links: {} },
        },
      ],
    });
    const reader = f.reader();
    expect(await reader.getWorkspace("local", "p")).toBeNull();
    expect(await reader.getWorkspace("deleted", "p")).toBeNull();
    expect(await reader.getWorkspace("tombstone", "p")).toBeNull();
    expect(await reader.getWorkspace("empty-deleted", "p")).toMatchObject({ id: "empty-deleted", deleted_at: "" });
    expect(await reader.getWorkspaceByShorthand("p", "EMPTY")).toBeNull();
    expect(await reader.getWorkspaceByShorthand("p", "")).toBeNull();
    await f.snapshot("eligible", { shorthand: "LIVE" });
    expect(await reader.getWorkspaceByShorthand("p", "")).toMatchObject({ id: "eligible" });
  } finally {
    await f.close();
  }
});

test("unscoped lookup pages actual project metadata and skips hidden, blocked and removed projects", async () => {
  const f = await workspaceReadsFixture();
  try {
    f.work.hide("p");
    for (let index = 0; index < 201; index++) {
      const id = `a${String(index).padStart(3, "0")}`;
      f.state.local.projects.create({ id, name: id });
      f.work.hide(id);
    }
    await f.snapshot("remote", { project: "blocked" });
    f.work.freeze("blocked");
    await f.snapshot("remote", { project: "removed" });
    f.state.local.projects.remove("removed");
    await f.snapshot("remote", { project: "z-offline" });
    const pages = spyOn(f.state.local.projects, "page");
    try {
      expect(await f.reader().getWorkspace("remote")).toMatchObject({ project_id: "z-offline" });
      expect(pages.mock.calls).toEqual([
        [undefined, 200],
        ["a199", 200],
      ]);
    } finally {
      pages.mockRestore();
    }
  } finally {
    await f.close();
  }
});

test("selected incompatible body data is an error rather than a silently shortened unique window", async () => {
  const f = await workspaceReadsFixture();
  try {
    const snapshot = await f.snapshot("remote");
    await snapshot.records.commit({
      operationId: crypto.randomUUID(),
      edits: [
        {
          id: snapshot.recordId,
          kind: "history-workspace",
          set: { "/row/name": null },
        },
      ],
    });
    await expect(f.reader().getWorkspaceByShorthand("p", "WS1")).rejects.toThrow();
  } finally {
    await f.close();
  }
});

test("actual workspace SQL seeks the declared equality prefix and filters device metadata before selected-only file reads", async () => {
  const f = await workspaceReadsFixture();
  try {
    await f.snapshot("same", { device: "receiver" });
    await f.snapshot("same", { device: "sender-a" });
    await f.snapshot("same", { device: "sender-b" });
    await f.reader().getWorkspace("same", "p");
    await f.reopen();
    const reader = f.reader();
    const trace = traceWorkspaceQueries();
    const files = spyOn(fs, "openSync");
    try {
      expect(await reader.getWorkspace("same", "p")).not.toBeNull();
      expect(files.mock.calls.filter(([path]) => typeof path === "string" && path.endsWith(".value"))).toHaveLength(1);
      expect(await reader.getWorkspaceByShorthand("p", "WS1")).toBeNull();
      expect(files.mock.calls.filter(([path]) => typeof path === "string" && path.endsWith(".value"))).toHaveLength(3);
      expect(await reader.getWorkspaceByShorthand("p", "")).toBeNull();
      const selectedFiles = files.mock.calls.filter(([path]) => typeof path === "string" && path.endsWith(".value"));
      expect(selectedFiles).toHaveLength(5);
    } finally {
      files.mockRestore();
      trace.close();
    }
    expect(trace.traces).toHaveLength(3);
    const db = new Database(f.recordFile(), { readonly: true });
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
        expect(sql).toMatch(/sourceDevice.*<> \?/);
        const table = /FROM (rm_rows_[a-f0-9]+)/.exec(sql)![1]!;
        const catalog = db.query("SELECT name,type,rootpage,sql FROM sqlite_master WHERE tbl_name=?").all(table) as {
          name: string;
          type: string;
          rootpage: number;
          sql: string;
        }[];
        const tableRoot = catalog.find((row) => row.type === "table")!.rootpage;
        const tableCursor = vm.find((row) => row.opcode === "OpenRead" && row.p2 === tableRoot)!.p1;
        const seek = vm.find((row) => row.opcode === "SeekGE")!;
        expect(Number(seek.p4)).toBe(index === 2 ? 4 : 5);
        const device = vm.find((row) => row.opcode === "Variable" && row.p1 === (index === 2 ? 5 : 6))!;
        const residual = vm.find((row) => ["Eq", "Ne"].includes(row.opcode) && [row.p1, row.p3].includes(device.p2))!;
        expect(residual).toBeDefined();
        const firstBodyMetadata = vm.find((row) => row.opcode === "Column" && row.p1 === tableCursor && row.p2 === 2)!;
        expect(residual.addr).toBeLessThan(firstBodyMetadata.addr);
        const indexSql = catalog.find((row) => row.name === /USING INDEX (\w+)/.exec(plan)![1])!.sql;
        const indexRoot = catalog.find((row) => row.name === /USING INDEX (\w+)/.exec(plan)![1])!.rootpage;
        const indexCursor = vm.find((row) => row.opcode === "OpenRead" && row.p2 === indexRoot)!.p1;
        const indexDevice = vm.find(
          (row) => row.opcode === "Column" && row.p1 === indexCursor && [residual.p1, residual.p3].includes(row.p3),
        );
        expect(indexDevice).toBeDefined();
        const prefix = [...indexSql.matchAll(/\$\."h"\."([^"]+)"/g)].map((match) => match[1]);
        const expected =
          index === 0
            ? ["entityId", "pointLive", "projectId", "snapshotAvailable", "userId"]
            : ["projectId", ...(index === 1 ? ["shorthand"] : []), "shorthandLive", "snapshotAvailable", "userId"];
        expect(prefix.slice(0, expected.length)).toEqual(expected);
        expect(indexSql).toContain('$."h"."sourceDevice"');
        expect(indexSql).not.toContain('$."v"."snapshot"');
        return { sql, bindings, eqp, indexSql, vm, selectedValueFiles: index === 0 ? 1 : 2 };
      });
      console.log("WORKSPACE_QUERY_PROOF", JSON.stringify(proof));
    } finally {
      db.close();
    }
  } finally {
    await f.close();
  }
});
