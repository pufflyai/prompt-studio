import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSyncSpace } from "pst-sync/encryption";
import { createLiveConnection, type LiveConnection } from "pst-sync/relay";
import { documentPeer } from "../../features/extensions/publication/document-peer.fixture";
import { streamPersonalSession } from "../../features/sessions/endpoints/stream-personal-session";
import { inertSessionChannelHooks } from "../../features/sessions/session-store.test-utils";
import { createTestApp } from "../../test-utils/create-test-app";
import { createSessionLogFiles, historyNamespace } from "../personal-history/log-files";
import { genericSessionLogName } from "../personal-history/log-stream";
import { startRelayPersonalHistory } from "./personal";
import { personalReadSliceMs } from "./personal-context";

const until = async (condition: () => boolean | Promise<boolean>) => {
  const end = Date.now() + 5000;
  let met = await condition();
  while (!met && Date.now() < end) {
    await Bun.sleep(5);
    met = await condition();
  }
  expect(met).toBe(true);
};

test("an indexed conversation stays incomplete until its advertised log arrives and recovers without source edits", async () => {
  const source = await createTestApp();
  const receiverRoot = await mkdtemp(join(tmpdir(), "personal-history-recovery-"));
  const receiver = await createTestApp({ storageRoot: receiverRoot, databasePath: join(receiverRoot, "pstdio.db") });
  const receiverId = (await receiver.deps.environmentService.get()).environmentId;
  const withhold = new Map<string, () => void>();
  const firstRead = Promise.withResolvers<void>();
  const releaseRead = Promise.withResolvers<void>();
  let missingLog: string | undefined;
  let missingReads = 0;
  const peer = documentPeer([], {
    beforeRead: async (deviceId, logId) => {
      if (deviceId === receiverId && logId === missingLog) missingReads++;
      if (deviceId !== receiverId || missingLog || !withhold.has(logId)) return;
      // Withhold the first log the receiver actually selects; SQL row order is not a contract.
      missingLog = logId;
      withhold.get(logId)!();
      firstRead.resolve();
      await releaseRead.promise;
    },
  });
  const controller = new AbortController();
  const syncs: ReturnType<typeof startRelayPersonalHistory>[] = [];
  let reading: Promise<boolean> | undefined;
  let receiverLive: LiveConnection | undefined;
  let subscribed = false;
  let aborted = false;
  let wake = () => {};
  try {
    const project = await source.deps.projectService.create({ name: "Existing history recovery" });
    await receiver.deps.projectService.create({ id: project.id, name: project.name });
    const sessions = [];
    for (let index = 0; index < 2; index++)
      sessions.push(
        await source.deps.sessionService.create({
          project_id: project.id,
          title: `Previously saved conversation ${index}`,
          status: "in_progress",
          agent: "unavailable",
        }),
      );
    const messages = Array.from({ length: 5 }, (_, index) => ({
      id: `existing-${index}`,
      role: "assistant" as const,
      parts: [{ type: "text" as const, text: `Saved reply ${index}` }],
    }));
    for (const session of sessions) {
      const conversation = await source.deps.sessionService.store.create(session.id, inertSessionChannelHooks)
        .conversationReady;
      conversation.push({ op: "replace", path: "/messages", value: messages });
    }
    const config = {
      accountId: "owner",
      workbenchId: project.id,
      managerOrigin: peer.origin,
      relayOrigin: peer.origin,
      renewalGrant: "grant",
    };
    const namespace = historyNamespace({ ...config, projectId: project.id });
    const start = async (app: typeof source) => {
      const { environmentId: deviceId } = await app.deps.environmentService.get();
      const status = await app.deps.accountService.status();
      app.deps.accountService.status = async () => ({
        ...status,
        login: { ...config, deviceId },
        cloudProjects: [project.id],
        cloudProjectsLoaded: true,
      });
      app.deps.accountService.devices = async () => [];
      await app.deps.personalHistoryService.refreshIdentity();
      const access = async () => ({ token: deviceId, expiresAt: new Date(Date.now() + 60_000).toISOString() });
      if (app === receiver) {
        receiverLive = createLiveConnection({
          origin: peer.origin,
          projectId: project.id,
          access,
          signal: controller.signal,
        });
        receiverLive.listen((event) => {
          if (event.type === "subscribed" && missingLog === `~${event.topic}`) subscribed = true;
        });
      }
      const sync = startRelayPersonalHistory({
        deps: app.deps,
        config: { ...config, environmentId: deviceId },
        signal: controller.signal,
        access,
        live: receiverLive,
      });
      syncs.push(sync);
      return sync;
    };
    const sourceSync = await start(source);
    await until(async () => (await sourceSync.status()).downloaded && !(await sourceSync.status()).busy);
    sourceSync.close();
    await sourceSync.done;
    const space = await createSyncSpace({
      projectId: project.id,
      spaceOwner: config.accountId,
      keys: [{ generation: 1, secret: "B".repeat(43) }],
    });
    const writerId = await source.deps.extensionStorageService.logs.writerId();
    const logs = [];
    for (const session of sessions) {
      const logId = `~${await space.documentId(genericSessionLogName(session.id, writerId))}`;
      const saved = [...peer.documents.get(logId)!];
      expect(saved.length).toBeGreaterThan(0);
      logs.push({ session, logId, saved, savedState: peer.states.get(logId)! });
      withhold.set(logId, () => {
        // The peer captures this array before beforeRead; clear it while preserving the encrypted snapshot.
        peer.documents.get(logId)!.splice(0);
        peer.states.delete(logId);
      });
    }
    const sourceRows = await Promise.all(sessions.map(({ id }) => source.deps.sessionService.get(id)));
    // The durable index is available before its first conversation log. The source stays stopped.
    const receiverSync = await start(receiver);
    await firstRead.promise;
    // Local work yields the receive pass. Its resume must retain an already-attempted missing log.
    await receiver.deps.sessionService.create({
      project_id: project.id,
      title: "Local work during catch-up",
      status: "completed",
      agent: "unavailable",
    });
    await Bun.sleep(personalReadSliceMs + 100);
    releaseRead.resolve();
    await until(async () => {
      const status = await receiverSync.status();
      return Boolean(status.startedAt) && !status.busy;
    });
    const { session, logId, saved, savedState } = logs.find(({ logId }) => logId === missingLog)!;
    const healthy = sessions.find(({ id }) => id !== session.id)!;
    const conversation = source.deps.sessionService.store.get(session.id)!.conversation!;
    expect(await receiver.deps.personalHistoryService.getSession(session.id)).not.toBeNull();
    expect(await receiver.deps.personalHistoryService.logs.read(namespace, session.id)).toEqual([]);
    expect(await receiverSync.status()).toMatchObject({ downloaded: false, firstDownloaded: false });
    expect(await receiver.deps.personalHistoryService.logs.read(namespace, healthy.id)).toEqual(messages.slice(0, -1));

    const readsBeforeOpening = missingReads;
    const beforeOpening = await receiverSync.status();
    const frames: { event: string; data: unknown }[] = [];
    reading = streamPersonalSession(session.id, receiver.deps, {
      get aborted() {
        return aborted;
      },
      onAbort() {},
      sleep: () => new Promise<void>((resolve) => (wake = resolve)),
      write: async (event, data) => {
        frames.push({ event, data });
      },
    });
    // A local patch can precede admission. Opening the reader must leave the scheduled retry intact.
    await until(() => subscribed && frames.some(({ event }) => event === "patch"));
    expect(await receiverSync.status()).toMatchObject({ startedAt: beforeOpening.startedAt, downloaded: false });
    expect(missingReads).toBe(readsBeforeOpening);
    peer.documents.set(logId, saved);
    peer.states.set(logId, savedState);
    // The failed source's scheduled retry must recover without a source edit or a manual reset.
    await until(async () => (await receiverSync.status()).downloaded);
    const expected = messages.slice(0, -1);
    const exported = await receiver.app.request(`/v1/sessions/${session.id}/conversation`);
    expect(exported.status).toBe(200);
    expect((await exported.json()).messages).toEqual(expected);
    await until(() => JSON.stringify(frames).includes("Saved reply 3"));
    // A fresh file reader sees the durable pages, independent of previews or provider access.
    expect(await createSessionLogFiles(receiverRoot).read(namespace, session.id)).toEqual(expected);
    expect(await Promise.all(sessions.map(({ id }) => source.deps.sessionService.get(id)))).toEqual(sourceRows);
    expect(conversation.getMessages()).toEqual(messages);
  } finally {
    releaseRead.resolve();
    aborted = true;
    wake();
    await reading;
    for (const sync of syncs) sync.close();
    controller.abort();
    await Promise.all(syncs.map((sync) => sync.done));
    await receiverLive?.done;
    await peer.close();
    await receiver.close();
    await rm(receiverRoot, { recursive: true, force: true });
    await source.close();
  }
}, 30_000);
