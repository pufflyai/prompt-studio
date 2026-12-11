import { expect, test } from "bun:test";
import { createSyncSpace } from "pstdio-sync/encryption";
import { createDocumentRelay } from "pstdio-sync/relay";
import { documentPeer } from "../../features/extensions/publication/document-peer.fixture";
import { createTestApp } from "../../test-utils/create-test-app";
import { expectRejection } from "../../test-utils/expect-rejection";
import { messageEntries } from "../personal-history/log-entries";
import { createLogProgress } from "../personal-history/log-progress";
import { genericSessionLogName } from "../personal-history/log-stream";
import { personalLogStreamsFixture } from "../personal-history/log-stream.fixture";
import {
  createPersonalContext,
  createPersonalReaders,
  personalReadSliceMs,
  remotePersonalSessions,
} from "./personal-context";

test("yielding history catch-up retains missing conversations without reporting a complete download", async () => {
  const app = await createTestApp();
  let delayed: string | undefined;
  const peer = documentPeer([], {
    beforeRead: async (_deviceId, id) => {
      if (id !== delayed) return;
      delayed = undefined;
      await Bun.sleep(personalReadSliceMs + 100);
    },
  });
  const controller = new AbortController();
  let readers: ReturnType<typeof createPersonalReaders> | undefined;
  try {
    const project = await app.deps.projectService.create({ name: "History slices" });
    const { environmentId } = await app.deps.environmentService.get();
    const config = {
      workbenchId: project.id,
      environmentId,
      accountId: "owner",
      managerOrigin: peer.origin,
      relayOrigin: peer.origin,
      renewalGrant: "grant",
    };
    const context = createPersonalContext(config, app.deps);
    const files = app.deps.personalHistoryService.logs;
    const source = await personalLogStreamsFixture(project.id, files, "source");
    await context.history.patchRecords("sessions", { id: source.writerId, ownerId: "owner", name: "Source" }, [
      { id: "one" },
      { id: "two" },
    ]);
    await context.history.writeHeads(
      new Map([
        ["one", 1],
        ["two", 1],
      ]),
      new Map(),
      new Map([
        ["one", "append-log-v1"],
        ["two", "append-log-v1"],
      ]),
    );
    // Choose the missing log from this receiver's actual order, not another database's row order.
    const [missing, healthy] = await remotePersonalSessions(context.history, environmentId);
    const space = await createSyncSpace({
      projectId: project.id,
      spaceOwner: "owner",
      keys: [{ generation: 1, secret: "B".repeat(43) }],
    });
    const relay = (documentId: string) =>
      createDocumentRelay({
        origin: peer.origin,
        space,
        documentId,
        signal: controller.signal,
        token: async () => "fixture",
      });
    const message = {
      id: "saved",
      role: "assistant" as const,
      parts: [{ type: "text" as const, text: "Saved history" }],
    };
    const stream = await source.streams.open(healthy!, source.writerId, space, relay);
    await stream.store.append({ lines: messageEntries(0, message) });
    await stream.sync.publish();
    delayed = `~${await space.documentId(genericSessionLogName(missing!, source.writerId))}`;
    const progress = createLogProgress();
    const snapshots: boolean[] = [];
    readers = createPersonalReaders(app.deps, files, context.namespace, environmentId, context, progress, () => {
      snapshots.push(progress.status(new Set()).downloaded);
    });
    await readers.readLogs(space, relay, new Set(), () => true);
    expect(readers.unread()).toBe(true);
    await expectRejection(readers.readLogs(space, relay, new Set(), () => true)).toThrow(
      "Session history has not reached its published head",
    );
    expect(await files.read(context.namespace, healthy!)).toEqual([message]);
    expect(await files.read(context.namespace, missing!)).toEqual([]);
    expect(snapshots).not.toContain(true);
    expect(progress.status(new Set())).toMatchObject({ downloaded: false, download: { completed: 1, total: 2 } });
  } finally {
    readers?.liveReceiver.close();
    controller.abort();
    await peer.close();
    await app.close();
  }
}, 30_000);
