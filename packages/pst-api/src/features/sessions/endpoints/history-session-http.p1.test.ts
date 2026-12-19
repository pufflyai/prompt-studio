import { expect, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { sessionReadsFixture } from "../../../services/core-records/history/session-reads.fixture";
import { workspaceReadsFixture } from "../../../services/core-records/history/workspace-reads.fixture";
import type { AppBindings } from "../../../types";
import { getSessionHandler, getSessionRoute } from "./get-session";

test("session HTTP reads the real Core published snapshot and prefers its own SQLite session", async () => {
  const owners: Array<() => Promise<void>> = [];
  let exitReads = 0;
  const failures: unknown[] = [];
  try {
    const source = await sessionReadsFixture();
    owners.unshift(() => source.close());
    const receiver = await workspaceReadsFixture();
    owners.unshift(() => receiver.close());
    const history = receiver.state.manager.core.historySessionReads({
      identity: receiver.identity,
      projectWork: receiver.work,
    });
    owners.unshift(() => history.close());
    const published = await source.session("remote-session");
    // Transfer the actual publisher's value through the receiver's real Records writer; no relay claim.
    await receiver.state.manager.records.forOwner(receiver.owner()).commit({
      operationId: "receive-session",
      edits: [
        {
          id: published.sessionId,
          kind: "history-session",
          replace: (await published.records.get(published.sessionId))!.value,
        },
      ],
    });
    const app = new OpenAPIHono<AppBindings>();
    app.openapi(
      getSessionRoute,
      getSessionHandler({
        sessionService: receiver.state.app.sessionsDBService,
        workspaceSessionService: receiver.state.app.workspaceSessionsDBService,
        personalHistoryService: history,
        activityEventsService: {
          async listByResource() {
            exitReads++;
            throw new Error("This fixture has no ended local run");
          },
        },
      }),
    );
    const read = () => app.request("/sessions/remote-session");
    const remote = await read();
    expect(remote.status).toBe(200);
    expect(await remote.json()).toMatchObject({
      id: "remote-session",
      title: "remote-session",
      workspace_id: null,
      device: { ownerId: "alice", id: "sender", name: "sender" },
      lastExit: null,
    });
    receiver.state.local.workspaces.create({
      id: "local-workspace",
      project_id: "p",
      name: "Local",
      workspace_shorthand: "WS1",
    });
    receiver.state.local.sessions.create({
      id: "remote-session",
      project_id: "p",
      title: "Local session",
      workspace_id: "local-workspace",
    });
    const local = await read();
    expect(local.status).toBe(200);
    expect(await local.json()).toMatchObject({ title: "Local session", workspaceId: "local-workspace" });
    expect(exitReads).toBe(0);
    expect(receiver.runtimeReads).toBe(0);
    expect(receiver.nativeWatches).toBe(1);
  } catch (error) {
    failures.push(error);
  }
  for (const close of owners) {
    try {
      await close();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length) throw new AggregateError(failures, "Session HTTP fixture cleanup failed");
});
