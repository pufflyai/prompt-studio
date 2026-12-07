import { afterEach, describe, expect, mock, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HarnessOperation } from "pstdio-api-contracts";
import { folderWorkspaceCapabilities } from "pstdio-db";
import { testHarnessId } from "../../harnesses/test-harness-registry";
import { ProjectFolderMissingError } from "../../projects/project-folder-missing";
import { createSessionQueueLifecycle } from "../session-queue-lifecycle";
import { createTrackedSessionStore } from "../session-store.test-utils";
import { createSessionHandler } from "./create-session";

const homeWorkspace = {
  id: "home",
  project_id: "project-1",
  root_path: "/repo",
  execution_kind: "local",
  provider_id: "pstdio.root",
  provider_state: "ready",
  provider_capabilities_json: folderWorkspaceCapabilities,
};

const FAKE_ID = testHarnessId("fake");

const readJsonLines = (filePath: string) =>
  readFileSync(filePath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);

const waitForLogEntry = async (filePath: string, predicate: (entry: Record<string, unknown>) => boolean) => {
  const startedAt = Date.now();

  while (Date.now() - startedAt < 1_000) {
    if (existsSync(filePath)) {
      try {
        const entry = readJsonLines(filePath).find(predicate);
        if (entry) return entry;
      } catch {
        // The async file target may expose the file before the full JSON line is flushed.
      }
    }

    await Bun.sleep(20);
  }

  return existsSync(filePath) ? (readJsonLines(filePath).find(predicate) ?? null) : null;
};

const createContext = (signal?: AbortSignal, operation?: HarnessOperation) => {
  const response: { status: number; body: unknown } = { status: 201, body: null };

  return {
    context: {
      req: {
        raw: new Request("http://localhost/sessions", { method: "POST", signal }),
        valid: () => ({
          project_id: "project-1",
          title: "Session",
          prompt: "Run task",
          agent: FAKE_ID,
          model: "fake-model",
          operation,
        }),
      },
      json: (jsonBody: unknown, status: number) => {
        response.status = status;
        response.body = jsonBody;
        return response;
      },
    },
    response,
  };
};

const createDeps = (options: { beforeHarness?: () => Promise<void>; activityError?: Error } = {}) => {
  const transitionStatus = mock(async () => ({ id: "session-1", project_id: "project-1", status: "failed" }));
  const link = mock(async () => ({}));
  const createActivity = mock(async () => {
    if (options.activityError) throw options.activityError;
    return {};
  });
  const dispatch = mock(async () => ({ queue_position: 1 }));
  const start = mock(async () => {
    throw new Error("startup boom");
  });

  return {
    deps: {
      projectService: {
        get: async () => ({ id: "project-1" }),
      },

      workspaceService: {
        getDefault: async () => homeWorkspace,
        get: async () => homeWorkspace,
        getByShorthand: async () => null,
      },
      workspaceSessionService: {
        getWorkspaceBySessionId: async () => null,
        link,
      },
      sessionService: {
        create: async () => ({
          id: "session-1",
          project_id: "project-1",
          status: "in_progress",
          title: "Session",
          agent: FAKE_ID,
        }),
        get: async () => ({ id: "session-1", project_id: "project-1", status: "in_progress", agent: FAKE_ID }),
        countActive: mock(async () => 0),
        transitionStatus,
        store: createTrackedSessionStore(),
      },
      sessionQueueLifecycle: createSessionQueueLifecycle(),
      sessionQueueEntriesService: {
        createDispatchStarted: dispatch,
        listPending: async () => [],
        remove: async () => {},
      },
      workspaceCapacityService: { hasCapacity: async () => true },
      settingsService: {
        get: async () => ({ max_concurrent_sessions: null }),
      },
      eventBus: {
        emit: () => {},
      },
      harnessRegistry: {
        get: async () => {
          await options.beforeHarness?.();
          return { listModels: async () => [{ id: "fake-model" }], start };
        },
      },
      activityEventsService: {
        create: createActivity,
      },
      preferencesDBService: {
        get: async () => null,
      },
    } as unknown as Parameters<typeof createSessionHandler>[0],
    transitionStatus,
    link,
    createActivity,
    dispatch,
    start,
  };
};

describe("createSessionHandler admission", () => {
  test("preserves the error when a native session loses its folder after creation", async () => {
    const { deps, link, createActivity } = createDeps();
    const workspace = { ...homeWorkspace, is_default: true };
    const create = mock(async (input: Record<string, unknown>) => ({ id: "session-1", ...input }));
    Object.assign(deps.workspaceService, { maintenance: { isRunning: () => false } });
    deps.workspaceService.getDefault = (async () => workspace) as typeof deps.workspaceService.getDefault;
    deps.workspaceSessionService.getWorkspaceBySessionId = (async () => ({
      ...workspace,
      root_path: null,
    })) as typeof deps.workspaceSessionService.getWorkspaceBySessionId;
    Object.assign(deps.sessionService, { create });
    const { context } = createContext(undefined, { kind: "command", text: "/example" });
    const handler = createSessionHandler(deps);

    await expect(Promise.resolve(handler(context as never, undefined as never))).rejects.toBeInstanceOf(
      ProjectFolderMissingError,
    );
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ status: "completed" }), { emitStartedHook: false });
    expect(link).toHaveBeenCalledTimes(1);
    expect(createActivity).toHaveBeenCalledTimes(1);
  });

  test("a disconnected HTTP prompt still admits and records one session", async () => {
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const controller = new AbortController();
    const { deps, link, createActivity, dispatch } = createDeps({
      beforeHarness: () => {
        entered.resolve();
        return release.promise;
      },
    });
    const { context, response } = createContext(controller.signal);
    const creation = createSessionHandler(deps)(context as never, undefined as never);
    await entered.promise;
    controller.abort();
    release.resolve();
    await creation;

    expect(response.status).toBe(201);
    expect(link).toHaveBeenCalledTimes(1);
    expect(createActivity).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  test("an HTTP activity failure stops creation before dispatch", async () => {
    const failure = new Error("Activity storage is unavailable");
    const { deps, createActivity, dispatch, start, transitionStatus } = createDeps({ activityError: failure });
    const { context } = createContext();

    await expect(async () => await createSessionHandler(deps)(context as never, undefined as never)).toThrow(failure);

    expect(createActivity).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
    expect(transitionStatus).toHaveBeenCalledWith("session-1", "failed", { drainCapacity: false });
  });
});

describe("createSessionHandler logging", () => {
  const originalLogPath = process.env.PSTDIO_LOG_PATH;
  const originalLogLevel = process.env.PSTDIO_LOG_LEVEL;
  const tempRoots: string[] = [];

  afterEach(() => {
    if (originalLogPath === undefined) delete process.env.PSTDIO_LOG_PATH;
    else process.env.PSTDIO_LOG_PATH = originalLogPath;

    if (originalLogLevel === undefined) delete process.env.PSTDIO_LOG_LEVEL;
    else process.env.PSTDIO_LOG_LEVEL = originalLogLevel;

    for (const tempRoot of tempRoots.splice(0)) {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  test("logs the startup error when async agent spawn fails", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "pstdio-session-start-log-test-"));
    tempRoots.push(tempRoot);
    const logPath = join(tempRoot, "logs.jsonl");
    process.env.PSTDIO_LOG_PATH = logPath;
    process.env.PSTDIO_LOG_LEVEL = "info";

    const { deps, transitionStatus } = createDeps();
    const handler = createSessionHandler(deps);
    const { context, response } = createContext();

    await handler(context as never, undefined as never);

    expect(response.status).toBe(201);

    const entry = await waitForLogEntry(logPath, (item) => item.event === "session.spawn.failed");

    expect(entry).toMatchObject({
      component: "sessions",
      event: "session.spawn.failed",
      session_id: "session-1",
      project_id: "project-1",
      agent: FAKE_ID,
      cwd: "/repo",
      model: "fake-model",
    });
    expect((entry?.err as { message?: string } | undefined)?.message).toBe("startup boom");
    expect(transitionStatus).toHaveBeenCalledWith("session-1", "failed", expect.anything());
  });
});
