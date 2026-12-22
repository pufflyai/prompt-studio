import { expect, test } from "bun:test";
import { join } from "node:path";
import { type NativeFieldBinding, nativeFieldLifetime, openStore } from "pstdio-records";
import { expectRejection } from "../../test-utils/expect-rejection";
import { createSqliteRecordsFixture } from "../../test-utils/sqlite-records.fixture";
import { nativeFrame } from "../records-native/engine.fixture";
import { issuerFixture } from "../records-native/issuer.fixture";
import { NativeIssuerSecrets } from "../records-native/issuer-secrets";
import { ownerKey } from "./identity";

const owner = { projectId: "p", ownerId: "example" };
const kinds = { note: { text: ["/body"] } };
const binding = (): NativeFieldBinding => {
  const field = {
    projectId: "p",
    spaceKey: ownerKey(owner),
    ownerId: "example",
    itemId: "example:a",
    kind: "example/note",
    path: "/body",
  };
  return { ...field, lifetime: nativeFieldLifetime(field) };
};

test("the real manager Native engine preserves pending observations and original context through space reopen", async () => {
  const f = createSqliteRecordsFixture();
  const platform = await issuerFixture();
  const issuers = new NativeIssuerSecrets({
    storageRoot: join(f.home, "storage"),
    provider: platform.provider,
    env: {},
  });
  const source = new AbortController();
  const admission = { signal: source.signal, assertCurrent: () => source.signal.throwIfAborted() };
  let signer: Awaited<ReturnType<NativeIssuerSecrets["prepareAbsent"]>> | undefined;
  try {
    await f.records.registerKinds({ ...owner, kinds });
    await f.records.forOwner(owner).commit({
      operationId: "seed",
      edits: [{ id: "a", kind: "note", replace: { title: "before", body: "abc" } }],
    });
    await f.records.closeProject("p");
    const closed = openStore({ path: join(f.home, "records", "p", "project.db"), schema: {} });
    try {
      closed.commit({ meta: { joined: true } });
      await closed.durable();
    } finally {
      closed.close();
    }
    await f.records.registerKinds({ ...owner, kinds });
    const records = f.records.forOwner(owner);
    const observed = (await records.get("a"))!.at;
    const engine = await f.nativeEngine(owner);
    expect(await f.nativeEngine({ ...owner, ownerId: "another" })).toBe(engine);
    const field = binding();
    signer = await issuers.prepareAbsent({ field, replicaId: "device-a" });
    const opened = await engine.open({
      binding: field,
      signer,
      admission,
      lineageId: "ordinary-manager-edit",
      draftUUID: crypto.randomUUID(),
      familyId: "ordinary-family",
    });
    await issuers.markPublished(signer);
    const update = nativeFrame(opened.state, opened.context.writer.clientID, (text) => text.insert(3, "X"));
    const saved = await engine.submit({
      context: opened.context,
      signer,
      admission,
      update,
      memberSequence: 1,
      changes: [{ id: field.itemId, kind: field.kind, set: { "/title": "native" } }],
    });
    expect(saved.kind).toBe("ready");
    expect((await records.get("a"))?.value).toMatchObject({ title: "native", body: "abcX" });
    const stale = await records.commit({
      operationId: "stale-title",
      conditional: true,
      observed,
      edits: [{ id: "a", kind: "note", set: { "/title": "stale" } }],
    });
    expect(stale.state).toBe("refused");
    expect("conflicts" in stale && stale.conflicts).toEqual([{ id: "a", path: "/title" }]);
    await f.records.closeProject("p");
    await f.records.registerKinds({ ...owner, kinds });
    const reopened = await f.nativeEngine(owner);
    expect(reopened).not.toBe(engine);
    expect((await reopened.resume({ context: opened.context, signer, admission })).kind).toBe("snapshot");
    expect((await f.records.forOwner(owner).get("a"))?.value.body).toBe("abcX");
  } finally {
    source.abort(new Error("Manager Native test closed"));
    await f.records.close();
    signer?.release();
    await issuers.close();
    await platform.close();
    await f.close();
  }
});

test("home shutdown joins an already retiring Native space before closing shared owners", async () => {
  const f = createSqliteRecordsFixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let project: Promise<void> | undefined;
  let closing: Promise<void> | undefined;
  try {
    const engine = await f.nativeEngine(owner);
    const close = engine.close.bind(engine);
    engine.close = async () => {
      entered.resolve();
      await release.promise;
      await close();
    };
    project = f.records.closeProject("p");
    expect(f.records.closeProject("p")).toBe(project);
    await entered.promise;
    closing = f.records.close();
    expect(f.records.close()).toBe(closing);
    let settled = false;
    const done = closing.finally(() => {
      settled = true;
    });
    await Bun.sleep(0);
    expect(settled).toBe(false);
    release.resolve();
    await Promise.all([project, done]);
    await expectRejection(f.nativeEngine(owner)).toThrow("closed");
  } finally {
    release.resolve();
    await Promise.allSettled([project, closing]);
    await f.close();
  }
});
