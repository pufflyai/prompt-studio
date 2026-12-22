import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { eq } from "drizzle-orm";
import { projectKey } from "./accounts";
import { connectRelay, migrateRelayStorage } from "./database";
import { syncDocuments, syncObjectDeletions, syncProjects, syncUpdates } from "./document-schema";
import { createProjectAccess } from "./project-access";
import { createProjectCutover } from "./project-cutover";
import { retireLegacyDocuments } from "./retire-legacy-documents";

test("cutover drains admitted writes, freezes only legacy documents and separates callers' private heads", async () => {
  const url = process.env.SYNC_TEST_DATABASE_URL!;
  await migrateRelayStorage(url, resolve(import.meta.dir, "../../drizzle"));
  const control = connectRelay(url, 4);
  const access = createProjectAccess(control);
  const accountId = crypto.randomUUID();
  const key = projectKey(accountId, "p");
  const cutover = createProjectCutover(control);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  try {
    await control.db.insert(syncProjects).values({ projectKey: key, accountId, createdAt: new Date() });
    const doc = (spaceOwner: string | null, lastSequence: number, format: 1 | 2 = 1) => ({
      projectKey: key,
      spaceOwner,
      documentId: crypto.randomUUID(),
      lastSequence,
      format,
    });
    const shared = doc(null, 3),
      alice = doc("alice", 0),
      bob = doc("bob", 9),
      records = doc(null, 42, 2);
    await control.db.insert(syncDocuments).values([shared, alice, bob, records]);
    const writer = access.write(
      key,
      async () => {
        entered.resolve();
        await release.promise;
        await control.db
          .update(syncDocuments)
          .set({ lastSequence: 4 })
          .where(eq(syncDocuments.documentId, shared.documentId));
      },
      undefined,
      1,
    );
    await entered.promise;
    const first = cutover(key, accountId, "alice");
    release.resolve();
    await writer;
    const heads = await first;
    expect(heads.documents).toHaveLength(2);
    expect(heads.documents).toContainEqual({ spaceOwner: null, documentId: shared.documentId, lastSequence: 4 });
    expect(heads.documents).toContainEqual({ spaceOwner: "alice", documentId: alice.documentId, lastSequence: 0 });
    const [again, other] = await Promise.all([cutover(key, accountId, "alice"), cutover(key, accountId, "bob")]);
    expect(again).toEqual(heads);
    expect(other.documents).toHaveLength(2);
    expect(other.documents).toContainEqual({ spaceOwner: "bob", documentId: bob.documentId, lastSequence: 9 });
    const write = async () => "ok";
    const rejected = await access.write(key, write, undefined, 1).catch((error) => error);
    expect(rejected).toMatchObject({ status: 426, body: { error: "project-upgraded" } });
    expect(await access.write(key, write, undefined, 2)).toBe("ok");
    expect(await access.write(projectKey(accountId, "untouched"), write, undefined, 1)).toBe("ok");
    const read = await access.response(key, new AbortController().signal, async () => new Response("still readable"));
    expect(await read?.text()).toBe("still readable");
  } finally {
    release.resolve();
    await control.close();
  }
});

test("only frozen v1 documents retire after 30 days and their payloads use the deletion queue", async () => {
  const url = process.env.SYNC_TEST_DATABASE_URL!;
  await migrateRelayStorage(url, resolve(import.meta.dir, "../../drizzle"));
  const control = connectRelay(url);
  const accountId = crypto.randomUUID();
  const key = projectKey(accountId, "p");
  const untouched = projectKey(accountId, "q");
  const createdAt = new Date();
  const doc = (projectKey: string, format: 1 | 2) => ({
    projectKey,
    format,
    documentId: crypto.randomUUID(),
    spaceOwner: null,
    lastSequence: 1,
  });
  const legacy = doc(key, 1),
    privateDoc = { ...doc(key, 1), spaceOwner: "bob" },
    records = doc(key, 2),
    other = doc(untouched, 1);
  const update = (row: typeof legacy) => ({
    projectKey: row.projectKey,
    documentId: row.documentId,
    sequence: 1,
    updateId: crypto.randomUUID(),
    deviceId: "device",
    byteLength: 1,
    objectKey: crypto.randomUUID(),
    blobIds: [],
    createdAt,
  });
  const removed = update(legacy),
    retained = update(records);
  const rows = () =>
    control.db.select({ id: syncDocuments.documentId }).from(syncDocuments).where(eq(syncDocuments.projectKey, key));
  try {
    await control.db
      .insert(syncProjects)
      .values([key, untouched].map((projectKey) => ({ projectKey, accountId, createdAt })));
    await control.db.insert(syncDocuments).values([legacy, privateDoc, records, other]);
    await control.db.insert(syncUpdates).values([removed, retained, update(other)]);
    const before = await createProjectCutover(control)(key, accountId, accountId);
    const start = new Date("2020-01-01T00:00:00.000Z");
    await control.db.update(syncProjects).set({ cutoverAt: start }).where(eq(syncProjects.projectKey, key));
    await createProjectCutover(control)(key, accountId, accountId);
    const deadline = start.getTime() + 30 * 86400000;
    await retireLegacyDocuments(control, new Date(deadline - 1));
    expect(await rows()).toHaveLength(3);
    await retireLegacyDocuments(control, new Date(deadline));
    await retireLegacyDocuments(control, new Date(deadline + 1));
    expect(await rows()).toEqual([{ id: records.documentId }]);
    expect(await createProjectCutover(control)(key, accountId, accountId)).toEqual(before);
    const late = await createProjectCutover(control)(key, accountId, "bob");
    expect(late.documents).toContainEqual({ documentId: privateDoc.documentId, spaceOwner: "bob", lastSequence: 1 });
    expect(late.documents).toHaveLength(2);
    expect(await control.db.select().from(syncDocuments).where(eq(syncDocuments.projectKey, untouched))).toHaveLength(
      1,
    );
    expect(
      await control.db
        .select({ objectKey: syncUpdates.objectKey })
        .from(syncUpdates)
        .where(eq(syncUpdates.projectKey, key)),
    ).toEqual([{ objectKey: retained.objectKey }]);
    expect(
      await control.db
        .select({ objectKey: syncObjectDeletions.objectKey })
        .from(syncObjectDeletions)
        .where(eq(syncObjectDeletions.projectKey, key)),
    ).toEqual([{ objectKey: removed.objectKey }]);
  } finally {
    await control.close();
  }
});
