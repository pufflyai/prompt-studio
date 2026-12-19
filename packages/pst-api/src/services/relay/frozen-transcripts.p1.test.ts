import { expect, test } from "bun:test";
import { createSyncSpace } from "pstdio-sync/encryption";
import { createTestApp } from "../../test-utils/create-test-app";
import { messageEntries } from "../personal-history/log-entries";
import { createLogProgress } from "../personal-history/log-progress";
import { sessionLogName } from "../personal-history/log-publisher";
import { genericSessionLogName } from "../personal-history/log-stream";
import { logRelayFixture } from "../personal-history/log-transport.fixture";
import { publishLogUpdate } from "../personal-history/log-updates";
import { createPersonalContext, createPersonalReaders } from "./personal-context";
import { createFrozenTranscriptVerifier } from "./personal-documents";

test("a frozen private space verifies legacy and append-only local logs and remote transcripts", async () => {
  const app = await createTestApp();
  let readers: ReturnType<typeof createPersonalReaders> | undefined;
  try {
    const { id: workbenchId } = await app.deps.projectService.create({ name: "Mixed history" });
    const { environmentId } = await app.deps.environmentService.get();
    const config = {
      workbenchId,
      environmentId,
      accountId: "owner",
      managerOrigin: "https://accounts.example",
      relayOrigin: "https://relay.example",
      renewalGrant: "grant",
    };
    const context = { ...createPersonalContext(config, app.deps), upgraded: () => true };
    const { history, streams, namespace } = context;
    const writer = await streams.writerId();
    const files = app.deps.personalHistoryService.logs;
    await history.patchRecords("sessions", { id: writer, ownerId: "owner", name: "Here" }, [
      { id: "old" },
      { id: "new" },
    ]);
    await history.patchRecords("sessions", { id: "peer", ownerId: "owner", name: "There" }, [{ id: "remote" }]);
    await history.writeHeads(
      new Map([
        ["new", 1],
        ["old", 1],
        ["remote", 1],
      ]),
      new Map(),
      new Map([["new", "append-log-v1"]]),
    );
    const space = await createSyncSpace({
      projectId: workbenchId,
      spaceOwner: "owner",
      keys: [{ generation: 1, secret: "B".repeat(43) }],
    });
    const peer = logRelayFixture();
    const lines = messageEntries(0, { id: "msg", role: "assistant", parts: [{ type: "text", text: "message" }] });
    for (const id of ["old", "remote"]) {
      const doc = await space.documentId(sessionLogName(id));
      await publishLogUpdate(space, doc, peer.relay(doc), lines);
    }
    const local = await streams.open("new", writer, space, peer.relay);
    await local.store.append({ lines });
    await local.sync.publish();
    const receipts = new Map<string, number>();
    const frozen = (id: string) => ({
      ...peer.relay(id),
      bridge: {
        upgraded: () => true,
        freeze: async () => {},
        complete: async (head: number) => {
          receipts.set(id, head);
        },
      },
    });
    readers = createPersonalReaders(app.deps, files, namespace, writer, context, createLogProgress());
    await createFrozenTranscriptVerifier(context)(space, frozen);
    await readers.readLogs(space, frozen, new Set(["old", "new"]), () => false);
    expect(receipts).toEqual(
      new Map([
        [await space.documentId(sessionLogName("old")), 1],
        [await space.documentId(genericSessionLogName("new", writer)), 1],
        [await space.documentId(sessionLogName("remote")), 1],
      ]),
    );
    expect((await files.read(namespace, "old"))[0]?.id).toBe("msg");
  } finally {
    readers?.liveReceiver.close();
    await app.close();
  }
}, 30_000);
