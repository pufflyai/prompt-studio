import { expect, test } from "bun:test";
import { join } from "node:path";
import { createSqliteRecordsFixture } from "../../test-utils/sqlite-records.fixture";
import { nativeFrame } from "./engine.fixture";
import { createNativeFieldSessions } from "./field-sessions";
import { issuerFixture } from "./issuer.fixture";

const setup = async () => {
  const manager = createSqliteRecordsFixture();
  const platform = await issuerFixture();
  const owner = { projectId: "p", ownerId: "example.notes" };
  const register = () => manager.records.registerKinds({ ...owner, kinds: { note: { text: ["/body"] } } });
  await register();
  await manager.records
    .forOwner(owner)
    .commit({ operationId: "seed", edits: [{ id: "one", kind: "note", replace: { title: "Example", body: "abc" } }] });
  const create = () =>
    createNativeFieldSessions({
      manager,
      storageRoot: join(manager.home, "storage"),
      provider: platform.provider,
      env: {},
    });
  let fields = create();
  const lease = new AbortController();
  const request = {
    owner,
    id: "one",
    path: "/body",
    admission: { signal: lease.signal, assertCurrent: () => lease.signal.throwIfAborted() },
  };
  return {
    manager,
    platform,
    owner,
    request,
    lease,
    get fields() {
      return fields;
    },
    async restart() {
      await fields.close();
      await manager.restart();
      await register();
      fields = create();
    },
    async close() {
      await fields.close();
      await manager.close();
      await platform.close();
    },
  };
};
test("opening two native editors on one field shares its issuer, keeps separate writers and resumes after restart", async () => {
  const f = await setup();
  try {
    const [first, other] = await Promise.all([f.fields.open(f.request), f.fields.open(f.request)]);
    expect(first.initial.context.writer.clientID).not.toBe(other.initial.context.writer.clientID);
    const refs = [...f.platform.entries.keys()];
    expect(refs.filter((key) => !key.includes("#"))).toHaveLength(1);
    const update = nativeFrame(first.initial.state, first.initial.context.writer.clientID, (text) =>
      text.insert(3, "!"),
    );
    const saved = await first.submit({ context: first.initial.context, memberSequence: 1, update });
    expect(saved.kind).toBe("ready");
    expect((await f.manager.records.forOwner(f.owner).get("one"))?.value.body).toBe("abc!");
    const current = await other.snapshot(other.initial.context);
    expect(current.kind).toBe("snapshot");
    const context = first.initial.context;
    first.release();
    other.release();
    await f.restart();
    const resumed = await f.fields.open({ ...f.request, context });
    expect(resumed.initial.context.writer).toEqual(context.writer);
    expect([...f.platform.entries.keys()]).toEqual(refs);
    expect((await resumed.submit({ context, memberSequence: 1, update })).kind).toBe("ready");
    expect((await f.manager.records.forOwner(f.owner).get("one"))?.value.body).toBe("abc!");
    resumed.release();
  } finally {
    await f.close();
  }
});
test("missing and foreign fields cannot create replacement issuers, and revocation retires a live editor", async () => {
  const f = await setup();
  try {
    await expect(f.fields.open({ ...f.request, path: "/title" })).rejects.toThrow();
    await expect(f.fields.open({ ...f.request, id: "absent" })).rejects.toThrow();
    expect(f.platform.entries.size).toBe(0);
    const current = await f.fields.open(f.request);
    const context = current.initial.context;
    await expect(
      f.fields.open({ ...f.request, context: { ...context, binding: { ...context.binding, projectId: "q" } } }),
    ).rejects.toThrow();
    f.lease.abort(new Error("access revoked"));
    await expect(current.snapshot(context)).rejects.toThrow();
    current.release();
    await f.restart();
    f.platform.entries.clear();
    const source = new AbortController();
    await expect(
      f.fields.open({
        ...f.request,
        admission: { signal: source.signal, assertCurrent: () => source.signal.throwIfAborted() },
      }),
    ).rejects.toThrow();
    expect(f.platform.entries.size).toBe(0);
  } finally {
    await f.close();
  }
});
