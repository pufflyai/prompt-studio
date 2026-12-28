import { expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject, openProject } from "./planner-host.fixture";

test("the isolated SDK host discovers a generated project, filters, edits and reopens its board without PGlite", async () => {
  const root = mkdtempSync(join(tmpdir(), "planner-host-"));
  try {
    await createProject(root, 120);
    {
      using host = openProject(root);
      expect((await host.api.request("/v1/projects/p")).status).toBe(200);
      expect(() => host.connect("other", "pstdio.planner")).toThrow("owner");
      expect(() => host.connect("p", "other")).toThrow("owner");
      const { page, storage } = host.connect("p", "pstdio.planner");
      const first = await page();
      expect(first.rows.length).toBe(50);
      expect(first.rows[0]?.resource).toMatchObject({ id: "row-0", shorthand: "P-7000" });
      expect(first.rows[0]?.title).toBe("Card 0");
      const position = await storage.records.query({
        index: "ticket-view-native",
        fields: ["id"],
        offset: 50,
        limit: 2,
      });
      expect(position.records.map((row) => row.fields.id)).toEqual(["row-50", "row-51"]);
      const ready = await page("ready");
      expect(ready.rows).toHaveLength(40);
      expect(ready.rows.every((row) => row.attributes.status === "ready")).toBe(true);
      const id = storage.records.id("ticket:row-0");
      const changed: string[][] = [];
      const stop = storage.observe((event) => changed.push([...(event.recordIds ?? [])]), { recordIds: [id] });
      const before = await storage.records.read(id);
      const edit = {
        operationId: "move",
        edits: [{ recordId: id, expectedRevision: before.revision, set: { "/statusId": "done" } }],
      };
      const saved = await storage.records.commitIfCurrent(edit);
      expect(saved?.state).toBe("saved-locally");
      expect(await storage.records.commitIfCurrent(edit)).toEqual(saved);
      expect(await storage.records.commitIfCurrent({ ...edit, operationId: "stale" })).toBeNull();
      expect(changed).toEqual([[id]]);
      stop.close();
      expect((await page("ready")).rows).toHaveLength(39);
      await expect(storage.records.query({ index: "unknown" })).rejects.toThrow();
    }
    using reopened = openProject(root);
    const { page } = reopened.connect("p", "pstdio.planner");
    expect((await page("done")).rows[0]?.resource).toMatchObject({ id: "row-0", shorthand: "P-7000" });
    expect((await page("ready")).rows).toHaveLength(39);
    expect(readdirSync(root).every((file) => file.includes(".sqlite"))).toBe(true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);

test("the project refuses unsupported writes and unsupported probes without reporting empty results", async () => {
  const root = mkdtempSync(join(tmpdir(), "planner-unsupported-"));
  try {
    await createProject(root, 1);
    using host = openProject(root);
    const { storage, page } = host.connect("p", "pstdio.planner");
    await page();
    const id = storage.records.id("ticket:row-0");
    const saved = await storage.records.read(id);
    const set = { "/shorthand": "P-999" };
    const attempt = storage.records.commitIfCurrent({
      operationId: "renumber",
      edits: [{ recordId: id, set, expectedRevision: saved.revision }],
    });
    const probe = storage.records.query({ index: "ticket-missing-position", fields: ["id"], limit: 1 });
    const outcomes = await Promise.allSettled([attempt, probe]);
    expect(outcomes.map((result) => result.status)).toEqual(["rejected", "rejected"]);
    const invalid: Parameters<typeof storage.records.commitIfCurrent>[0]["edits"] = [
      { recordId: id, expectedRevision: saved.revision, set: { "": "invalid" } },
      { recordId: id, expectedRevision: saved.revision, unset: ["/statusId"] },
      { recordId: id, expectedRevision: saved.revision, set: { "/statusId": "unknown" } },
    ];
    for (const change of invalid) {
      await expect(storage.records.commitIfCurrent({ operationId: "invalid", edits: [change] })).rejects.toThrow(
        "Unsupported fixture edit",
      );
    }
    await expect(
      storage.records.commit({ operationId: "unconditional", edits: [{ recordId: id, set: { "/statusId": "done" } }] }),
    ).rejects.toThrow("Unsupported publication");
    expect(await storage.records.read(id)).toEqual(saved);
    expect(host.pending(20)).toHaveLength(10); // nine settings and definitions plus one ticket batch
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);

test("the project endpoints and storage agree on which project is available", async () => {
  const root = mkdtempSync(join(tmpdir(), "sqlite-routes-"));
  try {
    await createProject(root, 1);
    using host = openProject(root);
    const api = host.api;
    const list = await api.request("/v1/projects/query?limit=1");
    expect(list.status).toBe(200);
    const body = await list.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({ id: "p", name: "Generated", shorthand: "P", deletedAt: null });
    const project = await api.request("/v1/projects/p");
    expect(await project.json()).toEqual(body.items[0]);
    expect((await api.request("/v1/projects/absent")).status).toBe(404);
    expect((await api.request("/v1/projects/query?extra=1")).status).toBe(400);
    const active = host.connect("p", "pstdio.planner");
    const recordId = active.storage.records.id("ticket:row-0");
    const { revision } = await active.storage.records.read(recordId);
    host.work.freeze("p");
    await expect(
      active.storage.records.commitIfCurrent({
        operationId: "during-removal",
        edits: [{ recordId, expectedRevision: revision, set: { "/statusId": "done" } }],
      }),
    ).rejects.toThrow("removing");
    await host.work.drain("p");
    expect(host.pending(20)).toHaveLength(10); // nine settings and definitions plus one ticket batch
    host.work.hide("p");
    expect((await api.request("/v1/projects/p")).status).toBe(404);
    expect(await (await api.request("/v1/projects/query")).json()).toEqual({ items: [], nextCursor: null });
    expect(() => host.connect("p", "pstdio.planner")).toThrow("owner");
    await expect(active.page()).rejects.toThrow("owner");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);

test("the host preserves a reservation through a gap, independent ticket save and restart", async () => {
  const root = mkdtempSync(join(tmpdir(), "planner-reservations-"));
  try {
    await createProject(root, 2);
    let gap = "",
      id = "";
    {
      using host = openProject(root);
      const { resources } = host.connect("p", "pstdio.planner");
      const unused = await resources.allocate({ kind: "ticket" });
      gap = unused.id;
      expect(unused.shorthand).toBe("P-7002");
      await expect(resources.allocate({ kind: "other" })).rejects.toThrow("no allocation prefix");
    }
    {
      using host = openProject(root);
      const { resources, saveNew, page } = host.connect("p", "pstdio.planner");
      const next = await resources.allocate({ kind: "ticket" });
      id = next.id;
      expect(next.shorthand).toBe("P-7003");
      await expect(saveNew("never-allocated")).rejects.toThrow("number");
      await saveNew(id);
      await expect(saveNew(id)).rejects.toThrow();
      expect((await page()).rows.map((row) => row.resource?.shorthand).sort()).toEqual(["P-7000", "P-7001", "P-7003"]);
    }
    using host = openProject(root);
    const { resources, page } = host.connect("p", "pstdio.planner");
    expect(await resources.identity({ id: gap, kind: "ticket" })).toEqual({
      id: gap,
      kind: "ticket",
      shorthand: "P-7002",
      aliases: [],
    });
    expect((await page()).rows.find((row) => row.resource?.id === id)?.resource?.shorthand).toBe("P-7003");
    expect(host.pending(20)).toHaveLength(11);
    expect(host.reservations(10)).toHaveLength(3);
    host.work.freeze("p");
    await expect(resources.allocate({ kind: "ticket" })).rejects.toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a swapped reservation file cannot silently restart the number sequence", async () => {
  const root = mkdtempSync(join(tmpdir(), "planner-swapped-"));
  const other = mkdtempSync(join(tmpdir(), "planner-other-"));
  try {
    await createProject(root, 4);
    await createProject(other, 1);
    copyFileSync(join(other, "numbers.sqlite"), join(root, "numbers.sqlite"));
    expect(() => openProject(root)).toThrow("Mismatched");
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(other, { recursive: true, force: true });
  }
});

test("the isolated local host settles both owners without changing the saved-locally SDK outcome", async () => {
  const root = mkdtempSync(join(tmpdir(), "planner-local-"));
  try {
    await createProject(root, 2, "local");
    let id = "";
    {
      using host = openProject(root, "local");
      const { resources, saveNew, storage } = host.connect("p", "pstdio.planner");
      id = (await resources.allocate({ kind: "ticket" })).id;
      await saveNew(id);
      const recordId = storage.records.id(`ticket:${id}`);
      const before = await storage.records.read(recordId);
      const saved = await storage.records.commitIfCurrent({
        operationId: "move",
        edits: [{ recordId, expectedRevision: before.revision, set: { "/statusId": "done" } }],
      });
      expect(saved?.state).toBe("saved-locally");
    }
    expect(() => openProject(root, "relay")).toThrow();
    using host = openProject(root, "local");
    const { page } = host.connect("p", "pstdio.planner");
    expect((await page("done")).rows[0]?.resource).toMatchObject({ id, shorthand: "P-7002" });
    expect(host.pending(10)).toHaveLength(0);
    expect(host.reservations(10)).toHaveLength(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
