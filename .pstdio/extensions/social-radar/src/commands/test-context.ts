import type { ExtensionSessionsApi } from "@pstdio/sdk/extensions";
import { createMemoryRepoFiles, makeCommandContext } from "@pstdio/sdk/testing";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { radarKinds } from "../radar-records";

export const setup = () => {
  const { storage, close } = createMemoryRecords({ kinds: radarKinds, projectId: "proj-1" });
  const notifications: { title: string }[] = [];
  const events: unknown[] = [];
  const sessions: NonNullable<Awaited<ReturnType<ExtensionSessionsApi["get"]>>>[] = [];
  const settings = new Map<string, unknown>();
  // Each artifact mount gets its own files, as the host gives each mount its own folder.
  const mounts = new Map<string, ReturnType<typeof createMemoryRepoFiles>>();
  const mount = (id: string) => {
    const files = mounts.get(id) ?? createMemoryRepoFiles();
    mounts.set(id, files);
    return files;
  };
  const workspace = createMemoryRepoFiles();
  const ctx = makeCommandContext({
    storage,
    projectId: "proj-1",
    params: {},
    overrides: {
      sessions: {
        create: async (input) => {
          const session = {
            ...input,
            id: crypto.randomUUID(),
            status: "queued" as const,
            type: "session" as const,
            projectId: "proj-1",
            archived: false,
            agent: null,
            agentSessionId: null,
            sessionFileId: null,
            params: null,
            cwd: null,
            lastSelectedModel: null,
            workspaceId: input.workspaceId ?? null,
            originalSessionId: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
            lastRequestStarted: null,
            lastRequestEnded: null,
            usage: null,
            last_selected_model: null,
            workspace_id: input.workspaceId ?? null,
            original_session_id: null,
            created_at: "2026-01-01T00:00:00.000Z",
            updated_at: "2026-01-01T00:00:00.000Z",
            last_request_started: null,
            last_request_ended: null,
            anchors_json: [],
          };
          sessions.push(session);
          return session;
        },
        get: async (id) => sessions.find((session) => session.id === id) ?? null,
      },
      settings: {
        get: async (key) => settings.get(key),
        all: async () => Object.fromEntries(settings),
        set: async (key, value) => {
          settings.set(key, value);
        },
      },
      notify: {
        action: async (input) => {
          notifications.push(input);
          return { ...input, id: "notice" } as never;
        },
      },
      events: {
        emit: async (_event, payload) => {
          events.push(payload);
          return { delivered: 1 } as never;
        },
      },
      artifacts: { mount },
      workspaceFiles: workspace as never,
    },
  });
  return {
    ctx,
    close,
    storage,
    notifications,
    events,
    sessions,
    settings,
    media: mount("post-media"),
    threadMedia: mount("thread-media"),
    workspace,
  };
};

export const foundThread = (runId: string, url = "https://news.ycombinator.com/item?id=42&utm_source=x") => ({
  runId,
  site: "hn" as const,
  url,
  title: "How do you manage several agents?",
  excerpt: "I need a workbench.",
  topic: "coding agents",
  mention: false,
  intent: "asking-for-tool" as const,
  relevance: 3 as const,
  reason: "Direct tool request",
  snapshot: {
    takenAt: "2026-09-28T07:00:00.000Z",
    post: { author: "dana", body: "I need a workbench." },
    comments: [{ id: "c1", author: "sam", body: "Same here." }],
  },
});

export const newPost = (runId: string) => ({
  runId,
  kind: "demo" as const,
  site: "x" as const,
  title: "Review page for agent diffs",
  draft: "I built a review page in ten minutes.",
  reason: "Two threads ask for review pages.",
  tags: ["#BuildInPublic"],
  basedOn: ["abc123"],
});

export const finish = (runId: string) => ({
  runId,
  summary: "Found one useful discussion.",
  searches: { hn: 1 },
  skippedSites: [{ site: "x", reason: "No browser tool", needsLogin: false }],
});
