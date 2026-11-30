import { expect, test } from "bun:test";
import { createLiveConnection, type LiveConnection } from "pstdio-sync/relay";
import { documentPeer } from "../../features/extensions/publication/document-peer.fixture";
import { inertSessionChannelHooks } from "../../features/sessions/session-store.test-utils";
import { createTestApp } from "../../test-utils/create-test-app";
import { historyNamespace } from "../personal-history/log-files";
import { startRelayPersonalHistory } from "./personal";
import { personalReadSliceMs } from "./personal-context";

type App = Awaited<ReturnType<typeof createTestApp>>;

const until = async (condition: () => boolean | Promise<boolean>, timeout = 10_000) => {
  const end = Date.now() + timeout;
  while (!(await condition()) && Date.now() < end) await Bun.sleep(10);
  expect(await condition()).toBe(true);
};
const message = (id: string) => ({ id, role: "assistant" as const, parts: [{ type: "text" as const, text: id }] });
const savedSession = async (app: App, projectId: string, title: string) => {
  const session = await app.deps.sessionService.create({
    project_id: projectId,
    title,
    status: "completed",
    agent: "unavailable",
  });
  const conversation = await app.deps.sessionService.store.create(session.id, inertSessionChannelHooks)
    .conversationReady;
  conversation.push({ op: "add", path: "/messages/0", value: message(`${title} message`) });
  await app.deps.sessionService.update(session.id, {});
  return session.id;
};

// A device that joins a project with thousands of sessions reads their logs for hours. Its own sessions must still
// reach the account's other devices while it reads.
test("a device publishes its new sessions while it is still reading another device's history", async () => {
  const existing = await createTestApp();
  const joining = await createTestApp();
  const controller = new AbortController();
  const syncs: ReturnType<typeof startRelayPersonalHistory>[] = [];
  const lives: LiveConnection[] = [];
  const joiningDevice = (await joining.deps.environmentService.get()).environmentId;
  // Reads of the existing device's documents by the joining device, once it started receiving messages.
  const existingDocuments = new Set<string>();
  const firstReads = new Set<string>();
  let receiving = false;
  const held: (() => void)[] = [];
  let released = false;
  const peer = documentPeer([], {
    beforeRead: async (deviceId, id) => {
      if (deviceId !== joiningDevice || !existingDocuments.has(id) || firstReads.has(id)) return;
      firstReads.add(id);
      if (!receiving || released) return;
      const { promise, resolve } = Promise.withResolvers<void>();
      held.push(resolve);
      await promise;
    },
  });
  try {
    const project = await existing.deps.projectService.create({ name: "Joined project" });
    await joining.deps.projectService.create({ id: project.id, name: project.name });
    const existingSessions: string[] = [];
    for (let index = 0; index < 4; index++)
      existingSessions.push(await savedSession(existing, project.id, `Existing ${index}`));
    const start = async (app: App) => {
      const { environmentId: deviceId } = await app.deps.environmentService.get();
      const status = await app.deps.accountService.status();
      app.deps.accountService.status = async () => ({
        ...status,
        login: { accountId: "owner", deviceId, managerOrigin: peer.origin, relayOrigin: peer.origin },
        cloudProjects: [project.id],
        cloudProjectsLoaded: true,
      });
      app.deps.accountService.devices = async () => [];
      await app.deps.personalHistoryService.refreshIdentity();
      const access = async () => ({ token: deviceId, expiresAt: new Date(Date.now() + 60_000).toISOString() });
      const live = createLiveConnection({
        origin: peer.origin,
        projectId: project.id,
        access,
        signal: controller.signal,
      });
      lives.push(live);
      const sync = startRelayPersonalHistory({
        deps: app.deps,
        config: {
          accountId: "owner",
          environmentId: deviceId,
          workbenchId: project.id,
          managerOrigin: peer.origin,
          relayOrigin: peer.origin,
          renewalGrant: "grant",
        },
        signal: controller.signal,
        access,
        live,
      });
      syncs.push(sync);
      return sync;
    };
    const existingSync = await start(existing);
    await until(async () => {
      const status = await existingSync.status();
      return Boolean(status.completedAt) && !status.busy;
    });
    for (const id of peer.documents.keys()) existingDocuments.add(id);
    const received = joining.deps.personalHistoryService.messageReceived;
    joining.deps.personalHistoryService.messageReceived = (...args) => {
      receiving = true;
      received(...args);
    };
    await start(joining);
    // The joining device read one conversation and is waiting for the next.
    await until(() => held.length === 1);
    // Reading had its slice, so the next local change gets a turn after this conversation.
    await Bun.sleep(personalReadSliceMs + 100);
    const created = await savedSession(joining, project.id, "Created while joining");
    held[0]!();
    await until(async () =>
      (await existing.deps.personalHistoryService.sessions(project.id)).some((row) => row.id === created),
    );
    // The joining device still had conversations to read when its session arrived.
    const joiningSync = syncs[1]!;
    expect((await joiningSync.status()).downloaded).toBe(false);
    // Once its reads continue, the joining device finishes the existing device's history.
    released = true;
    for (const release of held) release();
    const namespace = historyNamespace({ projectId: project.id, accountId: "owner", managerOrigin: peer.origin });
    await until(async () => {
      const logs = await Promise.all(
        existingSessions.map((id) => joining.deps.personalHistoryService.logs.read(namespace, id)),
      );
      return logs.every((messages) => messages.length === 1) && (await joiningSync.status()).downloaded;
    });
  } finally {
    released = true;
    for (const release of held) release();
    for (const sync of syncs) sync.close();
    controller.abort();
    for (const live of lives) live.close();
    await Promise.all(syncs.map((sync) => sync.done));
    await Promise.all(lives.map((live) => live.done));
    await peer.close();
    await joining.close();
    await existing.close();
  }
}, 60_000);
