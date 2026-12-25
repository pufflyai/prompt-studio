import type { CommandContext, RecordsResourcesApi } from "../extension-kernel";
import { createMemoryActivity } from "./memory-activity";
import { createMemoryRepoFiles } from "./memory-repo-files";

const unavailable = (): never => {
  throw new Error("Provide a test override for this host operation.");
};

export const createCommandContextDefaults = <
  Storage,
  Resources extends Pick<RecordsResourcesApi, "addAnchors" | "removeAnchors">,
>(input: {
  projectId: string;
  storage: Storage;
  resources: Resources;
}) => {
  const { projectId, storage, resources } = input;
  const settings: Record<string, unknown> = {};
  const mounts = new Map<string, ReturnType<typeof createMemoryRepoFiles>>();
  const mount = (key: string) => {
    let files = mounts.get(key);
    if (!files) {
      files = createMemoryRepoFiles();
      mounts.set(key, files);
    }
    return files;
  };
  const coreResource = (type: string, id: string) => ({ type, id, extensionId: "pstdio" });
  const invocationId = crypto.randomUUID();
  const base = {
    extensionId: "test.extension",
    name: "test-extension",
    projectId,
    project: { id: projectId, name: "Test Project", shorthand: "T" },
    storage,
    resources,
    commandId: "test.extension.command.test",
    invocationId,
    run: { id: invocationId },
    signal: new AbortController().signal,
    invocation: {},
    stream: { write: async () => {} },
    logger: { info: () => {}, warn: () => {}, error: () => {} },
    settings: {
      all: async () => ({ ...settings }),
      get: async (key) => settings[key],
      set: async (key, value) => {
        settings[key] = value;
      },
      delete: async (key) => {
        delete settings[key];
      },
    },
    navigation: { open: () => {} },
    events: { emit: async () => ({ delivered: 0 }) },
    notify: {
      setStatus: unavailable,
      setStatusByKey: unavailable,
      action: unavailable,
      dismiss: async () => [],
      resolve: async () => [],
      toast: async () => {},
    },
    views: {
      list: unavailable,
      create: unavailable,
      update: unavailable,
      remove: unavailable,
      reorder: unavailable,
      setDefault: unavailable,
    },
    artifacts: { mount },
    packageFiles: mount("package"),
    projectFiles: mount("project"),
    extensionFiles: mount("extension"),
    files: {
      readText: (id) => mount("files").readText(id),
      writeText: (id, text) => mount("files").writeText(id, text),
      createText: async ({ content }) => {
        const id = crypto.randomUUID();
        await mount("files").writeText(id, content);
        return { id };
      },
      delete: (id) => mount("files").delete(id),
    },
    skills: { list: async () => [] },
    workspaces: {
      rename: unavailable,
      listFiles: unavailable,
      readFile: unavailable,
      createDirectory: unavailable,
      createFile: unavailable,
      writeFile: unavailable,
      moveEntry: unavailable,
      deleteEntry: unavailable,
      diffFiles: unavailable,
      diffFile: unavailable,
      diffSummary: unavailable,
      addAnchors: async (id, anchors) => {
        await resources.addAnchors(coreResource("workspace", id), anchors);
      },
      removeAnchors: async (id, refs) => {
        await resources.removeAnchors(coreResource("workspace", id), refs);
      },
      getDevice: async () => ({ deviceId: "test-device", deviceName: "Test device" }),
      getCapacity: async () => ({ deviceId: "test-device", deviceName: "Test device", activeCount: 0, limit: null }),
      updateCapacity: unavailable,
      listProviders: async () => [],
      getDefault: async () => null,
      list: async () => [],
      query: async () => ({ items: [], nextCursor: null }),
      get: async () => null,
      getByShorthand: async () => null,
      create: unavailable,
      resolve: unavailable,
      cancel: unavailable,
      removeWorktree: unavailable,
      delete: unavailable,
    },
    sessions: {
      actions: { record: unavailable, recent: async () => [] },
      history: { search: unavailable, read: unavailable },
      submissions: { submit: unavailable, get: async () => null },
      observeMetadata: async () => ({ close() {} }),
      getConversation: unavailable,
      getConversationSources: unavailable,
      getQueuedMessages: unavailable,
      stream: unavailable,
      fork: unavailable,
      getExecutionState: unavailable,
      getForkState: unavailable,
      retainResources: unavailable,
      approve: unavailable,
      rename: unavailable,
      archive: unavailable,
      delete: unavailable,
      updateStatus: unavailable,
      removeQueuedFollowUp: unavailable,
      moveQueuedFollowUp: unavailable,
      getDraftHarnessCommands: unavailable,
      getHarnessCommands: unavailable,
      invokeHarnessOperation: unavailable,
      resolveSessionId: unavailable,
      uploadAttachment: unavailable,
      readAttachment: unavailable,
      deleteAttachment: unavailable,
      query: async () => ({ items: [], nextCursor: null }),
      get: async () => null,
      create: unavailable,
      followup: unavailable,
      stop: unavailable,
      addAnchors: async (id, anchors) => {
        await resources.addAnchors(coreResource("session", id), anchors);
      },
      removeAnchors: async (id, refs) => {
        await resources.removeAnchors(coreResource("session", id), refs);
      },
      getQueuedFollowUps: unavailable,
      updateQueuedFollowUp: unavailable,
      combineQueuedFollowUps: unavailable,
      steerQueuedFollowUp: unavailable,
    },
    notifications: { desktop: unavailable },
    activity: createMemoryActivity(),
    automation: { enqueue: unavailable, get: async () => undefined, list: async () => [], cancel: unavailable },
    // A signed-out device: every project is local until a test overrides the account.
    account: {
      deployment: unavailable,
      selectDeployment: unavailable,
      workspaceSession: async () => null,
      workspaceRequest: unavailable,
      status: async () => ({ login: null, cloudProjects: [], cloudProjectsLoaded: true, features: null }),
      login: unavailable,
      createTeam: unavailable,
      readTeamMembership: unavailable,
      writeTeamMembership: unavailable,
      loginStatus: unavailable,
      cancelLogin: unavailable,
      logout: unavailable,
      devices: unavailable,
      renameDevice: unavailable,
      removeDevice: unavailable,
      projectSyncStatus: async () => ({ state: "local", offlineReady: false }),
      retryProjectSyncSource: unavailable,
      syncProject: unavailable,
      stopProjectSync: unavailable,
      resolveReturnedChanges: unavailable,
    },
    process: { run: unavailable, runOrThrow: unavailable, spawnDetached: unavailable, spawn: unavailable },
    net: { findFreePort: unavailable },
    diagnostics: { capture: unavailable },
    connections: { request: unavailable, stream: unavailable, oauthStatus: unavailable, callTool: unavailable },
    commands: {
      discover: unavailable,
      execute: unavailable,
      continue: () => ({ type: "continue" }),
      patchParams: (params) => ({ type: "patchParams", params }),
      replaceParams: (params) => ({ type: "replaceParams", params }),
      replaceInvocation: (invocation) => ({ type: "replaceInvocation", invocation }),
      reject: (value) => ({ type: "reject", ...value }),
    },
  } satisfies Omit<CommandContext, "storage" | "resources"> & { storage: Storage; resources: Resources };
  return base;
};
