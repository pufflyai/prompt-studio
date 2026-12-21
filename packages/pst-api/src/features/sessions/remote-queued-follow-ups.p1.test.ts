import { expect } from "bun:test";
import { jsonSchema } from "pst-sync-contracts";
import { AccountRequestError } from "../../services/account/native-account";
import { withDeviceCommandAttachments } from "../../services/relay/device-command-attachments";
import { createDeviceCommandExecutor } from "../../services/relay/device-command-executor";
import { type RemoteHosts, remoteHistory, testRemoteSession } from "./remote-session.fixture";

const remoteQueue = async (hosts: RemoteHosts) => {
  const { source, target } = hosts;
  const project = await target.deps.projectService.create({ name: "Queue" });
  await source.deps.projectService.create({ id: project.id, name: project.name });
  const history = await remoteHistory(hosts, project.id, "Laptop");
  const { targetId } = history;
  const session = await target.deps.sessionService.create({
    project_id: project.id,
    title: "Remote",
    agent: "unavailable",
  });
  await history.session(session);
  const execute = createDeviceCommandExecutor(target.deps, project.id);
  let online = true;
  source.deps.accountService.start(
    async () => {},
    async () => ({ state: "synced", offlineReady: true }),
    async () => {},
    async () => {},
    async (projectId, deviceId, command, signal) => {
      expect([projectId, deviceId]).toEqual([project.id, targetId]);
      if (!online) throw new AccountRequestError("Device offline");
      return withDeviceCommandAttachments(source.deps, projectId, command, (value) =>
        execute(jsonSchema.parse(JSON.parse(JSON.stringify(value))), { signal }),
      );
    },
  );
  const path = `/v1/sessions/${session.id}/queued-follow-ups`;
  const request = (suffix = "", method = "GET", body?: unknown) =>
    source.app.request(`${path}${suffix}`, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return {
    source,
    target,
    project,
    session,
    history,
    targetId,
    execute,
    request,
    offline: () => {
      online = false;
    },
  };
};

testRemoteSession(
  "normal remote queue reads and edits retain target ownership and stale revision checks",
  async (hosts) => {
    const fixture = await remoteQueue(hosts);
    const { target, source, session, request } = fixture;
    const queue = target.deps.sessionQueueEntriesService;
    const first = await queue.create({
      session_id: session.id,
      request_kind: "follow_up",
      prompt: "First",
      model: "saved",
    });
    await queue.create({ session_id: session.id, request_kind: "follow_up", prompt: "Second", model: "saved" });
    const read = await request();
    expect(read.status).toBe(200);
    expect((await read.json()).requests.map((item: { prompt: string }) => item.prompt)).toEqual(["First", "Second"]);
    const updated = await request(`/${first.queue_position}`, "PATCH", {
      prompt: "Edited",
      expectedRevision: first.revision,
    });
    expect(updated.status).toBe(200);
    const saved = (await updated.json()).request;
    expect(saved).toMatchObject({ prompt: "Edited", model: "saved" });
    expect(
      (await request(`/${first.queue_position}`, "PATCH", { prompt: "Stale", expectedRevision: first.revision }))
        .status,
    ).toBe(409);
    const moved = await request(`/${first.queue_position}/move`, "POST", {
      direction: "down",
      expectedRevision: saved.revision,
    });
    expect(moved.status).toBe(200);
    const afterMove = await (await request()).json();
    expect(afterMove.requests.map((item: { prompt: string }) => item.prompt)).toEqual(["Second", "Edited"]);
    const [a, b] = afterMove.requests;
    const combined = await request(`/${b.queuePosition}/combine`, "POST", {
      sourcePosition: a.queuePosition,
      sourceRevision: a.revision,
      targetRevision: b.revision,
    });
    expect(combined.status).toBe(200);
    const merged = (await combined.json()).request;
    expect(merged.prompt).toContain("Second");
    expect(merged.prompt).toContain("Edited");
    expect((await request(`/${merged.queuePosition}?expectedRevision=${merged.revision}`, "DELETE")).status).toBe(200);
    expect((await (await request()).json()).requests).toEqual([]);
    expect(await source.deps.sessionService.get(session.id)).toBeNull();
    expect(await target.deps.sessionService.get(session.id)).not.toBeNull();
  },
);

testRemoteSession(
  "remote queue updates keep target-only attachments and import new attachments atomically",
  async (hosts) => {
    const fixture = await remoteQueue(hosts);
    const { source, target, project, session, request } = fixture;
    const upload = async (app: typeof source, name: string) => {
      const response = await app.app.request(`/v1/projects/${project.id}/session-attachments`, {
        method: "POST",
        headers: { "x-file-name": name, "content-type": "text/plain" },
        body: name,
      });
      expect(response.status).toBe(201);
      return (await response.json()).fileId as string;
    };
    const oldFile = await upload(target, "target.txt");
    const newFile = await upload(source, "source.txt");
    const first = await target.deps.sessionQueueEntriesService.create({
      session_id: session.id,
      request_kind: "follow_up",
      prompt: "First",
      attachments_json: [{ file_id: oldFile }],
    });
    const response = await request(`/${first.queue_position}`, "PATCH", {
      prompt: "With files",
      expectedRevision: first.revision,
      attachments: [{ file_id: oldFile }, { file_id: newFile }],
    });
    expect(response.status).toBe(200);
    expect(await target.deps.fileService.get(newFile)).not.toBeNull();
    const unusedFile = await upload(source, "unused.txt");
    expect(
      (
        await request(`/${first.queue_position}`, "PATCH", {
          prompt: "Stale",
          expectedRevision: first.revision,
          attachments: [{ file_id: unusedFile }],
        })
      ).status,
    ).toBe(409);
    expect(await target.deps.fileService.get(unusedFile)).toBeNull();
    expect(await target.deps.fileService.get(oldFile)).not.toBeNull();
    expect(await source.deps.fileService.get(oldFile)).toBeNull();
  },
);

testRemoteSession(
  "offline remote queue reads keep the shared preview and never save failed edits locally",
  async (hosts) => {
    const fixture = await remoteQueue(hosts);
    const { source, target, project, session, history, request } = fixture;
    const entry = await target.deps.sessionQueueEntriesService.create({
      session_id: session.id,
      request_kind: "follow_up",
      prompt: "Saved on Laptop",
    });
    await history.queue(session.id, [
      { queuePosition: entry.queue_position, revision: entry.revision, prompt: "Saved on Laptop", model: null },
    ]);
    fixture.offline();
    const queue = await request();
    expect(queue.status).toBe(200);
    expect((await queue.json()).requests).toMatchObject([{ prompt: "Saved on Laptop" }]);
    const messages = await source.app.request(`/v1/sessions/${session.id}/queued-messages`);
    expect(messages.status).toBe(200);
    expect((await messages.json()).messages[0].parts[0]).toEqual({ type: "text", text: "Saved on Laptop" });
    expect(
      (await request(`/${entry.queue_position}`, "PATCH", { prompt: "Do not save", expectedRevision: entry.revision }))
        .status,
    ).toBe(400);
    expect((await target.deps.sessionQueueEntriesService.get(entry.queue_position))?.prompt).toBe("Saved on Laptop");
    expect(await source.deps.sessionQueueEntriesService.listPendingBySession(session.id)).toEqual([]);
    const other = await target.deps.projectService.create({ name: "Other project" });
    expect(
      await fixture.execute(
        jsonSchema.parse({ type: "session.queueDelete", id: session.id, queuePosition: entry.queue_position }),
        { signal: new AbortController().signal },
      ),
    ).toMatchObject({ status: 200 });
    const foreign = await target.deps.sessionService.create({
      project_id: other.id,
      title: "Other",
      agent: "unavailable",
    });
    expect(
      await fixture.execute(jsonSchema.parse({ type: "session.queuedFollowUps", id: foreign.id }), {
        signal: new AbortController().signal,
      }),
    ).toMatchObject({ status: 404 });
    expect(project.id).not.toBe(other.id);
  },
);
