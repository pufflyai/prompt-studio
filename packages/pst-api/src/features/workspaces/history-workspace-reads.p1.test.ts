import { expect, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { HistoryWorkspaceReads } from "../../services/personal-history/workspace-reads";
import { expectRejection } from "../../test-utils/expect-rejection";
import type { AppBindings } from "../../types";
import { resolveSessionQueryWorkspaceId } from "../sessions/query-sessions";
import { getWorkspaceHandler, getWorkspaceRoute } from "./endpoints/get-workspace";

test("workspace shorthand HTTP reads join a cancelled history lookup before replying", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const request = new AbortController();
  const reason = new Error("Workspace request closed");
  const errors: Error[] = [];
  let observedSignal: AbortSignal | undefined;
  const history: Pick<HistoryWorkspaceReads, "getWorkspaceByShorthand"> = {
    async getWorkspaceByShorthand(_projectId, _shorthand, options) {
      observedSignal = options?.signal;
      entered.resolve();
      await release.promise;
      options?.signal?.throwIfAborted();
      return null;
    },
  };
  const app = new OpenAPIHono<AppBindings>();
  app.onError((error, c) => {
    errors.push(error);
    return c.json({ error: "closed" }, 503);
  });
  app.openapi(
    getWorkspaceRoute,
    getWorkspaceHandler({ workspaceService: { getByShorthand: async () => null }, personalHistoryService: history }),
  );
  const response = app.request("/workspaces/by-shorthand?projectId=p&shorthand=WS-1", { signal: request.signal });
  let settled = false;
  const completed = Promise.resolve(response).then((value) => {
    settled = true;
    return value;
  });
  try {
    await entered.promise;
    request.abort(reason);
    await Bun.sleep(0);
    expect(settled).toBe(false);
    release.resolve();
    expect((await completed).status).toBe(503);
    expect(observedSignal?.aborted).toBe(true);
    expect(errors).toEqual([reason]);
  } finally {
    release.resolve();
    await completed;
  }
});

test("session workspace resolution joins cancelled point reads without starting shorthand fallback", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const request = new AbortController();
  const reason = new Error("Session query closed");
  let shorthandReads = 0;
  let observedSignal: AbortSignal | undefined;
  const history: HistoryWorkspaceReads = {
    async getWorkspace(_id, _projectId, options) {
      observedSignal = options?.signal;
      entered.resolve();
      await release.promise;
      options?.signal?.throwIfAborted();
      return null;
    },
    async getWorkspaceByShorthand() {
      shorthandReads++;
      return null;
    },
  };
  const lookup = resolveSessionQueryWorkspaceId(
    {
      workspaceService: { get: async () => null, getByShorthand: async () => null },
      personalHistoryService: history,
    },
    "p",
    "WS-1",
    request.signal,
  );
  let settled = false;
  const observed = lookup
    .catch((error: unknown) => error)
    .then((value) => {
      settled = true;
      return value;
    });
  try {
    await entered.promise;
    request.abort(reason);
    await Bun.sleep(0);
    expect(settled).toBe(false);
    release.resolve();
    expect(await observed).toBe(reason);
    expect(observedSignal).toBe(request.signal);
    expect(shorthandReads).toBe(0);
  } finally {
    release.resolve();
    await observed;
  }
});

test("session workspace resolution keeps local precedence and checks cancellation before lookup", async () => {
  let localReads = 0;
  let remoteReads = 0;
  const deps = {
    workspaceService: {
      get: async () => {
        localReads++;
        return { id: "local", project_id: "p" };
      },
      getByShorthand: async () => null,
    },
    personalHistoryService: {
      getWorkspace: async () => {
        remoteReads++;
        return null;
      },
      getWorkspaceByShorthand: async () => null,
    },
  };
  expect(await resolveSessionQueryWorkspaceId(deps, "p", "local")).toBe("local");
  const request = new AbortController();
  request.abort(new Error("Already closed"));
  await expectRejection(resolveSessionQueryWorkspaceId(deps, "p", "local", request.signal)).toThrow("Already closed");
  expect(localReads).toBe(1);
  expect(remoteReads).toBe(0);
});
