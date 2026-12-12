import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { historyFixture } from "./history.fixture";
import { historyItemId } from "./identity";
import { historyKinds } from "./kinds";

test("preinsert history links stay outside snapshot windows until capture and survive publication", async () => {
  const f = await historyFixture();
  try {
    const records = f.records.forOwner(f.owner());
    for (const kind of ["session", "workspace"] as const)
      await records.commit({
        operationId: `preinsert-${kind}`,
        edits: [
          {
            id: historyItemId(kind, "device-a", kind),
            kind: `history-${kind}`,
            set: { "/links": { "workspace:previous": { role: "context" } } },
          },
        ],
      });
    const history = f.query();
    expect(await history.session("session")).toBeUndefined();
    expect(await history.workspace("workspace")).toBeUndefined();
    expect(await history.sessions({ limit: 1, count: true })).toMatchObject({ rows: [], total: 0, next: null });
    expect(await history.workspaces({ limit: 1, count: true })).toMatchObject({ rows: [], total: 0, next: null });
    await f.reopen();
    f.local.sessions.create({ id: "session", project_id: "p", title: "Captured session" });
    f.local.workspaces.create({
      id: "workspace",
      project_id: "p",
      name: "Captured workspace",
      workspace_shorthand: "WS1",
    });
    await f.publisher().drain();
    expect((await f.query().sessions({ limit: 1, count: true })).total).toBe(1);
    expect((await f.query().workspaces({ limit: 1, count: true })).total).toBe(1);
    expect((await f.query().session("session"))?.row.title).toBe("Captured session");
    expect((await f.query().workspace("workspace"))?.row.name).toBe("Captured workspace");
    for (const kind of ["session", "workspace"] as const)
      expect((await f.records.forOwner(f.owner()).get(historyItemId(kind, "device-a", kind)))?.value.links).toEqual({
        "workspace:previous": { role: "context" },
      });
  } finally {
    await f.close();
  }
});

test("every history snapshot window and count seeks its declared project equality index", async () => {
  const f = await historyFixture();
  let sqlite: Database | undefined;
  try {
    sqlite = new Database(await f.privateDatabase(), { readonly: true });
    const values: Record<string, string | number> = {
      "/projectId": "p",
      "/deviceId": "device-a",
      "/archived": 0,
      "/workspaceId": "workspace",
    };
    for (const kind of ["history-session", "history-workspace"] as const)
      for (const index of historyKinds[kind].indexes) {
        const fields = index.equality;
        const expression = (field: string) => `json_extract(val, '$.${JSON.stringify(field.slice(1))}')`;
        const where = `kind = 'core/${kind}' AND vdel = 0 AND ${fields.map((field) => `${expression(field)} = ?`).join(" AND ")}`;
        const params = fields.map((field) => values[field]!);
        for (const sql of [
          `SELECT id FROM items WHERE ${where} ORDER BY ${expression("/updatedAt")} DESC, id DESC LIMIT 2`,
          `SELECT count(*) FROM items WHERE ${where}`,
        ]) {
          const plan = sqlite
            .query<{ detail: string }, (string | number)[]>(`EXPLAIN QUERY PLAN ${sql}`)
            .all(...params)
            .map((row) => row.detail)
            .join(" | ");
          expect(plan).toMatch(/SEARCH items USING (?:COVERING )?INDEX ixk_/);
          expect(plan).not.toMatch(/USE TEMP B-TREE|SCAN items/);
        }
      }
  } finally {
    sqlite?.close();
    await f.close();
  }
});
