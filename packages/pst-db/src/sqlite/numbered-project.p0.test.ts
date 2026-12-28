import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { orderedBody, projectBoundedOrderedOperation, verifyOrderedOperation } from "pst-sync/records";
import { numberedProject } from "./numbered-project.fixture";

const scope = { accountId: "account", workbenchId: "project", extensionId: "example.cards" };
const input = {
  operationId: "action",
  resourceId: "resource",
  recordId: "local",
  kind: "card",
  prefix: "P",
  number: 7000,
  value: { title: "Example", status: "ready", position: "A" },
};
const project = (body: unknown) => {
  const row = body as typeof input.value;
  return { group: row.status, position: row.position, fields: { title: row.title } };
};
function setup() {
  const dir = mkdtempSync(join(tmpdir(), "numbered-project-"));
  const path = join(dir, "test.sqlite");
  const open = (extensionId = scope.extensionId) => numberedProject(path, { ...scope, extensionId }, project);
  return {
    path,
    open,
    [Symbol.dispose]() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test("a core claim, numbered record and two ordered requests survive reopen as one creation", async () => {
  using f = setup();
  {
    using first = f.open();
    await first.create(input);
    await first.create(input);
    await expect(first.create({ ...input, number: 8 })).rejects.toThrow("reused");
  }
  using next = f.open();
  const row = next.page(1);
  expect(row.rows).toEqual([{ id: "local", number: "P-7000", fields: { title: "Example" } }]);
  expect(row.groups).toEqual([{ category: "ready", total: 1 }]);
  const pending = next.pending(10);
  expect(pending.map((entry) => entry.extensionId)).toEqual(["pstdio", scope.extensionId]);
  for (const entry of pending) expect(await verifyOrderedOperation(entry.operation)).toEqual(entry.operation);
  using file = new Database(f.path, { readonly: true });
  const stored = file
    .query<{ core: string; card: string }, []>(
      "SELECT n.body AS core,c.body AS card FROM cards c JOIN claims n ON c.resource=n.resource",
    )
    .get()!;
  const expected = [
    {
      id: input.resourceId,
      extensionId: scope.extensionId,
      kind: input.kind,
      prefix: input.prefix,
      value: input.number,
      aliases: [],
    },
    input.value,
  ];
  for (const [index, body] of [stored.core, stored.card].entries()) {
    const record = JSON.parse(body);
    expect(orderedBody(record).value).toEqual(expected[index]!);
    const fromQueue = await projectBoundedOrderedOperation(new Map(), pending[index]!.operation, new Map());
    expect(fromQueue).toEqual([record]);
  }
  expect(pending.map((entry) => entry.operation.edits[0]?.recordId)).toEqual(["resource", "local"]);
  expect(() => numberedProject(f.path, { ...scope, accountId: "other" }, project)).toThrow("owner");
  expect(() => numberedProject(f.path, { ...scope, workbenchId: "other" }, project)).toThrow("owner");
  expect(() => f.open("pstdio")).toThrow("owner");
});

test("interleaved owners share the project number space without sharing local IDs or requests", async () => {
  using f = setup();
  using a = f.open();
  using b = f.open("other.cards");
  await Promise.all([a.create(input), b.create({ ...input, resourceId: "other", number: 8 })]);
  expect(a.page(2).rows.map((row) => row.number)).toEqual(["P-7000"]);
  expect(b.page(2).rows.map((row) => row.number)).toEqual(["P-8"]);
  const third = { ...input, operationId: "next", resourceId: "third", recordId: "more" };
  await expect(b.create(third)).rejects.toThrow();
  expect(b.pending(10)).toHaveLength(2);
  expect(b.page(2).rows).toHaveLength(1);
  await b.create({ ...third, number: 9 });
  expect(b.page(2).groups).toEqual([{ category: "ready", total: 2 }]);
  expect(a.page(2).groups).toEqual([{ category: "ready", total: 1 }]);
  expect(a.pending(10)).toHaveLength(2);
});

test("process exit between claim and projection leaves neither an orphan nor an undeliverable request", async () => {
  using f = setup();
  const script = `
 import {numberedProject} from "./numbered-project.fixture";
 const store=numberedProject(process.env.TARGET,${JSON.stringify(scope)},()=>process.exit(37));
 await store.create(${JSON.stringify(input)});
 `;
  const child = Bun.spawnSync([process.execPath, "-e", script], {
    cwd: import.meta.dir,
    env: { ...process.env, TARGET: f.path },
  });
  expect(child.exitCode).toBe(37);
  using reader = f.open();
  expect(reader.page(10)).toEqual({ rows: [], groups: [] });
  expect(reader.pending(10)).toEqual([]);
  await reader.create(input);
  expect(reader.page(10).rows).toHaveLength(1);
});

test("owner queues preserve creation order and isolate competing allocations", async () => {
  using f = setup();
  using a = f.open();
  using b = f.open("other.cards");
  const raced = await Promise.allSettled([a.create(input), b.create({ ...input, resourceId: "other" })]);
  expect(raced.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  const first = raced[0]?.status === "fulfilled" ? a : b;
  const second = first === a ? b : a;
  expect(second.pending(1)).toEqual([]);
  const next = { ...input, operationId: "a", recordId: "next", resourceId: "new", number: 3 };
  await first.create(next);
  expect(first.page(2).rows.map((row) => row.number)).toEqual(["P-7000", "P-3"]);
  expect(
    first
      .pending(1)
      .map((entry) => entry.operation.edits[0]?.recordId)
      .at(-1),
  ).toBe("local");
  expect(
    first
      .pending(2)
      .map((entry) => entry.operation.edits[0]?.recordId)
      .at(-1),
  ).toBe("next");
  await expect(first.create({ ...next, recordId: "again", operationId: "again", number: 4 })).rejects.toThrow();
  expect(first.pending(10)).toHaveLength(4);
  expect(() => first.page(501)).toThrow();
  expect(() => first.pending(0)).toThrow();
});

test("every owner key must round-trip before a database is created", () => {
  using f = setup();
  for (const key of ["accountId", "workbenchId", "extensionId"]) {
    expect(() => numberedProject(f.path, { ...scope, [key]: "\ud800" }, project)).toThrow("Invalid key");
  }
});
