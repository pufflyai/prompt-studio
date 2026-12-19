import { expect, spyOn, test } from "bun:test";
import { type ResourceRef, resourceKey } from "pstdio-api-contracts/extension-kernel";
import { createSqliteRecordsFixture } from "../../test-utils/sqlite-records.fixture";
import { coreItemReference } from "../records/references";
import { createCoreResourceActivity } from "./activity";

const author = { type: "user" as const, id: "alice", name: "Alice" };
const resource = { projectId: "p", extensionId: "example.notes", type: "document", id: "one" };
const storeFor = (state: ReturnType<typeof createSqliteRecordsFixture>) =>
  createCoreResourceActivity({
    records: state.records,
    projectId: "p",
    serial: (key, run) => state.records.withProjectAdmission("p", key, run),
    resourceReference: async (ref: ResourceRef) => {
      const row = await state.records.forOwner({ projectId: "p", ownerId: ref.extensionId! }).get(ref.id);
      if (!row) throw new Error("Test resource is missing");
      return coreItemReference(ref.extensionId!, row.kind, ref.id);
    },
  });
const setup = async () => {
  const state = createSqliteRecordsFixture();
  await state.records.registerKinds({ projectId: "p", ownerId: "example.notes", kinds: { note: {} } });
  await state.records.forOwner({ projectId: "p", ownerId: "example.notes" }).commit({
    operationId: "subjects",
    edits: [
      { id: "one", kind: "note", replace: { title: "One" } },
      { id: "two", kind: "note", replace: { title: "Two" } },
    ],
  });
  return state;
};

test("core Activity persists scoped discussions, retries, bounded pages, state and cross-owner references", async () => {
  const state = await setup();
  try {
    let activity = storeFor(state);
    const comment = await activity.append(resource, { key: "first", kind: "comment", body: "Review this" }, author);
    expect(await activity.append(resource, { key: "first", kind: "comment", body: "Review this" }, author)).toEqual(
      comment,
    );
    await expect(activity.append(resource, { key: "first", kind: "comment", body: "Changed" }, author)).rejects.toThrow(
      "key",
    );
    const concurrent = await Promise.all(
      Array.from({ length: 3 }, () =>
        activity.append(
          resource,
          { key: "same", kind: "comment", body: "One durable reply", replyToId: comment.id },
          author,
        ),
      ),
    );
    expect(new Set(concurrent.map((entry) => entry.id)).size).toBe(1);
    const first = await activity.query(resource, { limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBeString();
    const other = { ...resource, id: "two" };
    await activity.append(other, { key: "first", kind: "comment", body: "Other resource" }, author);
    expect((await activity.query(resource, { limit: 1, cursor: first.nextCursor! })).items).toHaveLength(1);
    await expect(activity.query(other, { cursor: first.nextCursor! })).rejects.toThrow("resource");
    expect(await activity.unresolved(resource)).toBe(1);
    await activity.resolve(resource, comment.id, true);
    expect(await activity.unresolved(resource)).toBe(0);
    const refs = await state.records.referencePage({
      owner: { projectId: "p", ownerId: "core" },
      target: "example.notes:one",
      dir: "in",
      source: { ownerId: "core", kind: "activity" },
      role: "subject",
      limit: 100,
    });
    expect(refs.rows).toHaveLength(2);
    await state.restart();
    activity = storeFor(state);
    expect((await activity.get(resource, comment.id)).resolved).toBe(true);
    await expect(activity.get(other, comment.id)).rejects.toThrow("resource");
  } finally {
    await state.close();
  }
});

test("core Activity requires the exact independent implementation and refuses replies to other resources", async () => {
  const state = await setup();
  try {
    const activity = storeFor(state);
    const revision = { workspaceId: "workspace", sessionId: "session", headSha: "a".repeat(40), revision: 1 };
    const implementation = await activity.append(
      resource,
      { key: "implementation", kind: "implementation", body: "Implemented", revision },
      author,
    );
    const review = {
      key: "review",
      kind: "review" as const,
      body: "Reviewed",
      revision,
      implementationId: implementation.id,
      verdict: "passed" as const,
    };
    await expect(activity.append(resource, review, author)).rejects.toThrow("independent");
    await expect(
      activity.append(
        resource,
        { ...review, revision: { ...revision, headSha: "b".repeat(40) } },
        { ...author, id: "reviewer" },
      ),
    ).rejects.toThrow("exact implementation");
    expect((await activity.append(resource, review, { ...author, id: "reviewer" })).implementationId).toBe(
      implementation.id,
    );
    await expect(activity.resolve(resource, implementation.id, true)).rejects.toThrow("discussion");
    const comment = await activity.append(resource, { key: "comment", kind: "comment", body: "Root" }, author);
    await expect(
      activity.append(
        { ...resource, id: "two" },
        { key: "bad-reply", kind: "comment", body: "Foreign", replyToId: comment.id },
        author,
      ),
    ).rejects.toThrow("discussion");
  } finally {
    await state.close();
  }
});

test("core Activity keeps large bodies and attachment bytes in assets with scoped imported access after reopen", async () => {
  const state = await setup();
  try {
    let activity = storeFor(state);
    const attachment = await activity.attach(resource, {
      key: "file",
      name: "evidence.txt",
      mimeType: "text/plain",
      data: new TextEncoder().encode("Evidence bytes"),
    });
    expect(
      await activity.attach(resource, {
        key: "file",
        name: "evidence.txt",
        mimeType: "text/plain",
        data: new TextEncoder().encode("Evidence bytes"),
      }),
    ).toEqual(attachment);
    await expect(
      activity.attach(resource, {
        key: "file",
        name: "evidence.txt",
        mimeType: "text/plain",
        data: new TextEncoder().encode("Changed bytes"),
      }),
    ).rejects.toThrow("key");
    const source = { ...resource, extensionId: "old.notes", id: "legacy" };
    const body = "Long body ".repeat(4000);
    const entry = await activity.append(
      resource,
      { key: "imported", kind: "comment", body, attachmentIds: [attachment.id] },
      author,
      { createdAt: "2025-01-01T00:00:00.000Z", source },
    );
    expect(entry.body).toBe(body);
    expect(entry.origin).toEqual({ resource: source, createdAt: "2025-01-01T00:00:00.000Z" });
    expect(await activity.hasImportedAttachment(resource, attachment.id, "old.notes")).toBe(true);
    expect(await activity.hasImportedAttachment(resource, attachment.id, "unrelated.owner")).toBe(false);
    await expect(activity.readAttachment({ ...resource, id: "two" }, attachment.id)).rejects.toThrow("resource");
    const raw = await state.records.forOwner({ projectId: "p", ownerId: "core" }).get(`activity:entry:${entry.id}`);
    expect(raw?.value.body).toBe("");
    expect(raw?.value.scope).toBe(resourceKey(resource));
    await state.restart();
    activity = storeFor(state);
    expect((await activity.get(resource, entry.id)).body).toBe(body);
    expect(new TextDecoder().decode((await activity.readAttachment(resource, attachment.id)).data)).toBe(
      "Evidence bytes",
    );
  } finally {
    await state.close();
  }
});

test("lost Activity responses retry the original durable entry after restart and unbound subjects do not guess an item kind", async () => {
  const state = await setup();
  try {
    const forOwner = state.records.forOwner;
    const core = forOwner({ projectId: "p", ownerId: "core" });
    spyOn(state.records, "forOwner").mockImplementation((owner) => (owner.ownerId === "core" ? core : forOwner(owner)));
    const commit = core.commit;
    let responses = 0;
    spyOn(core, "commit").mockImplementation(async (request) => {
      const saved = await commit(request);
      if (++responses === 1) throw new Error("Lost durable response");
      return saved;
    });
    let activity = createCoreResourceActivity({
      records: state.records,
      projectId: "p",
      serial: (key, run) => state.records.withProjectAdmission("p", key, run),
    });
    const body = { key: "lost", kind: "comment" as const, body: "Preserved evidence" };
    await expect(activity.append(resource, body, author)).rejects.toThrow("Lost durable response");
    const original = (await activity.query(resource, {})).items[0]!;
    expect(await activity.append(resource, body, author)).toEqual(original);
    expect(responses).toBe(1);
    expect(await core.refs(`activity:entry:${original.id}`, { dir: "out" })).toEqual([]);
    await state.restart();
    activity = createCoreResourceActivity({
      records: state.records,
      projectId: "p",
      serial: (key, run) => state.records.withProjectAdmission("p", key, run),
    });
    expect(await activity.append(resource, body, author)).toEqual(original);
  } finally {
    await state.close();
  }
});

test("imported attachment authorization seeks past one indexed reference page", async () => {
  const state = await setup();
  try {
    const activity = storeFor(state);
    const attachment = await activity.attach(resource, {
      name: "file.txt",
      mimeType: "text/plain",
      data: new Uint8Array([1]),
    });
    for (let index = 0; index < 101; index++)
      await activity.append(
        resource,
        { key: `import-${index}`, kind: "comment", body: "Imported", attachmentIds: [attachment.id] },
        author,
        { createdAt: "2025-01-01T00:00:00.000Z", source: { ...resource, extensionId: `source.owner${index}` } },
      );
    const owner = { projectId: "p", ownerId: "core" };
    const first = await state.records.referencePage({
      owner,
      target: `core:activity:attachment:${attachment.id}`,
      dir: "in",
      role: "attachment",
      source: { ownerId: "core", kind: "activity" },
      limit: 100,
    });
    expect(first.rows).toHaveLength(100);
    const last = await state.records.referencePage({
      owner,
      target: `core:activity:attachment:${attachment.id}`,
      dir: "in",
      role: "attachment",
      source: { ownerId: "core", kind: "activity" },
      limit: 100,
      after: first.next!,
    });
    expect(last.rows).toHaveLength(1);
    const entry = await state.records.forOwner(owner).get(last.rows[0]!.src.slice("core:".length));
    expect(await activity.hasImportedAttachment(resource, attachment.id, String(entry!.value.sourceOwner))).toBe(true);
    expect(
      await activity.hasImportedAttachment({ ...resource, id: "two" }, attachment.id, String(entry!.value.sourceOwner)),
    ).toBe(false);
  } finally {
    await state.close();
  }
});
