import { expect } from "bun:test";
import { testLocalServices } from "./local-services.test-fixture";
import { readSessionExit } from "./session-exit";

testLocalServices("execution exits retain actual stop causes and cannot describe a newer run", async (store) => {
  const project = await store.projects.create({ name: "Execution exits" });
  const activity = store.activity;
  const sessions = store.sessions;
  const session = await sessions.create({ project_id: project.id, title: "Execution", agent: "test" });
  expect(await readSessionExit(activity, { ...session, project_id: project.id })).toBeNull();
  const stopped = (await sessions.updateStatus(session.id, "cancelled", { exitCause: "user_stop" }))!;
  expect(await readSessionExit(activity, { ...stopped, project_id: project.id })).toMatchObject({
    cause: "user_stop",
    endedAt: stopped.last_request_ended,
  });
  expect(
    await readSessionExit(activity, {
      ...stopped,
      project_id: project.id,
      last_request_started: "2026-10-13T10:00:00.000Z",
    }),
  ).toBeNull();
  expect(await sessions.updateStatus(session.id, "disconnected")).toBeNull();
  expect(await readSessionExit(activity, { ...stopped, project_id: project.id })).toMatchObject({
    cause: "user_stop",
  });
  await sessions.updateStatus(session.id, "in_progress");
  const lost = (await sessions.updateStatus(session.id, "disconnected"))!;
  expect(await readSessionExit(activity, { ...lost, project_id: project.id })).toMatchObject({
    cause: "worker_lost",
  });
  await sessions.updateStatus(session.id, "in_progress");
  const unknown = (await sessions.updateStatus(session.id, "cancelled"))!;
  expect(await readSessionExit(activity, { ...unknown, project_id: project.id })).toMatchObject({ cause: "unknown" });
});

testLocalServices("same-run abort cleanup preserves explicit user stop evidence", async (store) => {
  const project = await store.projects.create({ name: "Cancellation precedence" });
  const sessions = store.sessions;
  const activity = store.activity;
  const session = await sessions.create({ project_id: project.id, title: "Owner", agent: "test" });
  await sessions.updateStatus(session.id, "cancelled", { exitCause: "user_stop" });
  const cleanup = (await sessions.updateStatus(session.id, "cancelled", {
    exitCause: "request_aborted",
    expectedLastRequestStarted: session.last_request_started,
  }))!;
  expect(await readSessionExit(activity, { ...cleanup, project_id: project.id })).toMatchObject({
    cause: "user_stop",
  });
});
