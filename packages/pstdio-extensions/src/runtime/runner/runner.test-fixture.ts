import { createMemoryActivity } from "@pstdio/sdk/testing";
import {
  type HostExtensionDefinition,
  type LegacyExtensionDefinition,
  legacyExtensionApi,
} from "pstdio-api-contracts/extension-host";
import { createMemoryResources, createMemoryStorage } from "pstdio-legacy-import/testing";
import type { ExtensionRuntime } from "../../types/runtime";
import { normalizeExtensionSources } from "../normalize";
import { failedProcessHandle } from "../process-owner";
import { type CommandRunner, type CommandRunnerEnvironment, createCommandRunner } from "./runner";

// Declares the log the process-mode surface coverage opens, so its factory resolves like a real one.
export const makeStorage = () => ({ api: createMemoryStorage({ logs: ["entries"] }) });

const createSessionResource = () => ({
  type: "session" as const,
  id: "",
  title: "",
  status: "in_progress" as const,
  archived: false,
  agent: null,
  cwd: null,
  usage: null,
  lastSelectedModel: null,
  workspaceId: null,
  originalSessionId: null,
  createdAt: "",
  updatedAt: "",
  lastRequestStarted: null,
  lastRequestEnded: null,
  last_selected_model: null,
  workspace_id: null,
  original_session_id: null,
  created_at: "",
  updated_at: "",
  last_request_started: null,
  last_request_ended: null,
  anchors_json: [],
});

export const stubEnvironment = (
  storage: CommandRunnerEnvironment["storage"],
  overrides: Partial<CommandRunnerEnvironment> = {},
): CommandRunnerEnvironment => {
  const queuedRequestsRequireHost = async () => {
    throw new Error("Queued requests require the host runtime.");
  };
  const environment: CommandRunnerEnvironment = {
    project: { id: "p1", name: "Prompt Studio", shorthand: "PS" },
    resources: createMemoryResources({}),
    storage,
    artifacts: { mount: () => ({}) as never },
    packageFiles: {
      exists: async () => false,
      readText: async () => "",
      readBytes: async () => new Uint8Array(),
      list: async () => [],
      listDirs: async () => [],
    },
    files: {
      readText: async () => "",
      writeText: async () => {},
      createText: async () => ({ id: "" }),
      delete: async () => {},
    },
    sessions: {
      observeMetadata: queuedRequestsRequireHost,
      getConversation: queuedRequestsRequireHost,
      getConversationSources: queuedRequestsRequireHost,
      getQueuedMessages: queuedRequestsRequireHost,
      stream: queuedRequestsRequireHost,
      fork: queuedRequestsRequireHost,
      getExecutionState: queuedRequestsRequireHost,
      getForkState: queuedRequestsRequireHost,
      retainResources: queuedRequestsRequireHost,
      approve: queuedRequestsRequireHost,
      rename: queuedRequestsRequireHost,
      archive: queuedRequestsRequireHost,
      delete: queuedRequestsRequireHost,
      updateStatus: queuedRequestsRequireHost,
      listActivity: queuedRequestsRequireHost,
      removeQueuedFollowUp: queuedRequestsRequireHost,
      moveQueuedFollowUp: queuedRequestsRequireHost,
      getDraftHarnessCommands: queuedRequestsRequireHost,
      getHarnessCommands: queuedRequestsRequireHost,
      invokeHarnessOperation: queuedRequestsRequireHost,
      resolveSessionId: queuedRequestsRequireHost,
      uploadAttachment: queuedRequestsRequireHost,
      readAttachment: queuedRequestsRequireHost,
      deleteAttachment: queuedRequestsRequireHost,
      query: async () => ({ items: [], nextCursor: null }),
      get: async () => null,
      create: async () => createSessionResource(),
      followup: async () => {},
      stop: async () => {},
      submissions: { submit: queuedRequestsRequireHost, get: async () => null },
      history: { search: queuedRequestsRequireHost, read: queuedRequestsRequireHost },
      getQueuedFollowUps: queuedRequestsRequireHost,
      updateQueuedFollowUp: queuedRequestsRequireHost,
      combineQueuedFollowUps: queuedRequestsRequireHost,
      steerQueuedFollowUp: queuedRequestsRequireHost,
      addAnchors: async () => {},
      removeAnchors: async () => {},
    },
    workspaces: {
      rename: async () => {
        throw new Error("Workspace operations require the host runtime.");
      },
      listFiles: async () => {
        throw new Error("Workspace operations require the host runtime.");
      },
      readFile: async () => {
        throw new Error("Workspace operations require the host runtime.");
      },
      createDirectory: async () => {
        throw new Error("Workspace operations require the host runtime.");
      },
      createFile: async () => {
        throw new Error("Workspace operations require the host runtime.");
      },
      writeFile: async () => {
        throw new Error("Workspace operations require the host runtime.");
      },
      moveEntry: async () => {
        throw new Error("Workspace operations require the host runtime.");
      },
      deleteEntry: async () => {
        throw new Error("Workspace operations require the host runtime.");
      },
      diffFiles: async () => {
        throw new Error("Workspace operations require the host runtime.");
      },
      diffFile: async () => {
        throw new Error("Workspace operations require the host runtime.");
      },
      diffSummary: async () => {
        throw new Error("Workspace operations require the host runtime.");
      },
      addAnchors: async () => {},
      removeAnchors: async () => {},
      getDevice: async () => ({ deviceId: "test-device", deviceName: "Test device" }),
      getCapacity: async () => ({ deviceId: "test-device", deviceName: "Test device", activeCount: 0, limit: null }),
      updateCapacity: async ({ limit }) => ({
        deviceId: "test-device",
        deviceName: "Test device",
        activeCount: 0,
        limit,
      }),
      listProviders: async () => [],
      getDefault: async () => null,
      list: async () => [],
      query: async () => ({ items: [], nextCursor: null }),
      get: async () => null,
      getByShorthand: async () => null,
      create: async () => ({ id: "" }),
      resolve: async () => ({}) as never,
      cancel: async () => ({ id: "" }),
      removeWorktree: async () => ({ removed: true }),
      delete: async () => {},
    },
    activity: { ...createMemoryActivity(), record: async () => ({ id: crypto.randomUUID() }) },
    notify: {
      setStatus: async () => null,
      setStatusByKey: async () => [],
      toast: async () => {},
      action: async () => ({}) as never,
      resolve: async () => [],
      dismiss: async () => [],
    },
    automation: {
      enqueue: async () => {
        throw new Error("Durable automation requires the host runtime.");
      },
      get: async () => undefined,
      list: async () => [],
      cancel: async () => {
        throw new Error("Durable automation requires the host runtime.");
      },
    },
    process: {
      run: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
      runOrThrow: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
      spawnDetached: async () => ({}),
      spawn: () => failedProcessHandle(new Error("No test process configured.")),
    },
    net: { findFreePort: async () => 0 },
    settings: {
      all: async () => ({}),
      get: async () => undefined,
      set: async () => {},
      delete: async () => {},
    },
    ...overrides,
    withScope: () => ({
      ...environment,
      sessions: environment.sessions,
      workspaces: environment.workspaces,
      connections: environment.connections,
      process: environment.process,
      terminal: environment.terminal,
    }),
  };
  return environment;
};

export function buildRuntime(definition: LegacyExtensionDefinition): ExtensionRuntime;
export function buildRuntime(definition: HostExtensionDefinition): ExtensionRuntime;
export function buildRuntime(definition: HostExtensionDefinition) {
  return normalizeExtensionSources([
    {
      extensionApiMode: legacyExtensionApi,
      packagePath: "/tmp/lab",
      sourcePath: "/tmp/lab/extension.ts",
      sourceKind: "local_path",
      manifest: {
        id: "pstdio.lab",
        name: "lab",
        version: "1.0.0",
        publisher: "pstdio",
        main: "./extension.ts",
        enginesPstdio: "^1.0.0",
      },
      definition,
    },
  ]);
}

type RunnerFixtureOptions = {
  onCommandFailure?: (extensionId: string, commandId: string, err: unknown) => void;
  maxDepth?: number;
  onDidDispatchEvent?: (eventId: string) => void;
};
export function makeRunner(definition: LegacyExtensionDefinition, opts?: RunnerFixtureOptions): CommandRunner;
export function makeRunner(definition: HostExtensionDefinition, opts?: RunnerFixtureOptions): CommandRunner;
export function makeRunner(definition: HostExtensionDefinition, opts: RunnerFixtureOptions = {}) {
  const runtime = buildRuntime(definition);
  const { api: storage } = makeStorage();
  return createCommandRunner(runtime, {
    buildEnvironment: () => stubEnvironment(storage),
    maxDepth: opts.maxDepth,
    onDidDispatchEvent: opts.onDidDispatchEvent,
    onCommandFailure: opts.onCommandFailure,
  });
}
