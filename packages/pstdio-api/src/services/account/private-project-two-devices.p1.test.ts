import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRelay } from "pstdio-db/test-fixtures/record-stream-relay";
import { createSyncSpace } from "pstdio-sync/encryption";
import { createRecordStreamSync } from "pstdio-sync/relay";
import { createAccountHostFixture } from "./native-host.fixture";

test("another device reads the converted public project without private text, provenance or revival", async () => {
  const root = await mkdtemp(join(tmpdir(), "private-two-devices-"));
  const first = await createAccountHostFixture(join(root, "first"));
  const second = await createAccountHostFixture(join(root, "second"));
  try {
    const project = await first.projects.create({ name: "Synthetic shared project" });
    await second.projects.create({ id: project.id, name: project.name });
    await first.account.registerLocalProject(project.id);
    const owner = { workbenchId: project.id, extensionId: "example.private" };
    const local = first.account.privateData.storage(project.id, owner.extensionId);
    await local.write(
      "opaque-owner",
      JSON.stringify({ text: "synthetic private bytes", source: "synthetic private provenance" }),
    );
    const before = await first.deps.extensionStorageService.open({ owner });
    await before.records.commit({
      operationId: "public-save",
      edits: [{ recordId: "public-note", replace: { text: "Shared project note" } }],
    });
    await expect(first.account.privateData.seal(project.id)).rejects.toThrow();
    await first.account.privateData.delete(project.id, true);
    await first.account.privateData.seal(project.id);
    await second.account.privateData.seal(project.id);
    const space = await createSyncSpace({
      projectId: project.id,
      spaceOwner: null,
      keys: [{ generation: 1, secret: "A".repeat(43) }],
    });
    const documentId = await space.documentId(JSON.stringify([owner.extensionId, "record-stream"]));
    const relay = createRelay();
    const synchronize = (host: typeof first) =>
      createRecordStreamSync({
        space,
        documentId,
        relay: relay.relay,
        store: host.deps.extensionStorageService.documents.recordStream(owner),
        quarantine: async (failure) => {
          throw failure;
        },
      }).synchronize();
    await synchronize(first);
    await synchronize(second);
    const received = await second.deps.extensionStorageService.open({ owner });
    expect((await received.records.read("public-note")).value).toEqual({ text: "Shared project note" });
    expect((await received.records.read("opaque-owner")).exists).toBe(false);
    expect(JSON.stringify(await received.records.list())).not.toContain("synthetic private");
    await expect(
      second.account.privateData.storage(project.id, owner.extensionId).read("opaque-owner"),
    ).rejects.toThrow();
    await first.account.privateData.seal(project.id);
    await synchronize(first);
    await synchronize(second);
    expect((await received.records.read("opaque-owner")).exists).toBe(false);
  } finally {
    await Promise.all([first.close(), second.close()]);
    await rm(root, { recursive: true, force: true });
  }
});
