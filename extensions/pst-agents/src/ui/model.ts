import { viewDataEvents, type WebviewEventsClient } from "@pstdio/sdk/extensions";
import { agentsChanged } from "../events";

export function mergePage<T extends { id: string }>(fresh: readonly T[], retained: readonly T[]) {
  const ids = new Set(fresh.map((item) => item.id));
  return [...fresh, ...retained.filter((item) => !ids.has(item.id))];
}

type Attachment = { fileId: string; name: string };
type Task = { key: string; prompt: string; threadId?: string; attachments?: Attachment[] };

export function createTaskSender<T extends { requestId?: string; status?: string }>(
  submit: (input: Task) => Promise<T>,
) {
  const attempts = new Map<string | undefined, Task>();
  let pending = false;
  return async (prompt: string, enabled: boolean, threadId?: string, attachments: Attachment[] = []) => {
    if (!enabled) throw new Error("Turn Supervisor On to submit this draft.");
    if (pending) return;
    let request = attempts.get(threadId);
    if (
      !request ||
      request.prompt !== prompt ||
      JSON.stringify(request.attachments ?? []) !== JSON.stringify(attachments)
    ) {
      request = {
        key: crypto.randomUUID(),
        prompt,
        ...(threadId ? { threadId } : {}),
        ...(attachments.length ? { attachments } : {}),
      };
      attempts.set(threadId, request);
    }
    pending = true;
    try {
      const result = await submit(request);
      if (result.requestId || result.status === "refused") attempts.delete(threadId);
      return result;
    } finally {
      pending = false;
    }
  };
}

export function createReflectionSender(submit: (request: { runId: string; key: string }) => Promise<void>) {
  const attempts = new Map<string, { key: string; pending?: Promise<void> }>();
  return (runId: string) => {
    const attempt = attempts.get(runId) ?? { key: crypto.randomUUID() };
    if (attempt.pending) return attempt.pending;
    attempts.set(runId, attempt);
    attempt.pending = Promise.resolve()
      .then(async () => {
        await submit({ runId, key: attempt.key });
        attempts.delete(runId);
      })
      .finally(() => {
        attempt.pending = undefined;
      });
    return attempt.pending;
  };
}

export function createLoader<T>(
  read: () => Promise<T>,
  subscribe: (refresh: () => void, current: () => T | undefined) => () => void,
) {
  let state: { data?: T; error?: string; loading: boolean } = { loading: true };
  let generation = 0;
  let stopped = false;
  const listeners = new Set<() => void>();
  const publish = () => {
    for (const listener of listeners) listener();
  };
  const refresh = async () => {
    const request = ++generation;
    state = { ...state, loading: true, error: undefined };
    publish();
    try {
      const data = await read();
      if (!stopped && request === generation) state = { data, loading: false };
    } catch (error) {
      if (!stopped && request === generation) state = { ...state, error: String(error), loading: false };
    }
    if (!stopped && request === generation) publish();
  };
  return {
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start() {
      stopped = false;
      const stop = subscribe(
        () => {
          void refresh();
        },
        () => state.data,
      );
      void refresh();
      return () => {
        stopped = true;
        generation++;
        stop();
      };
    },
    refresh,
    replaceData(data: T) {
      if (stopped) return;
      generation++;
      state = { data, loading: false };
      publish();
    },
  };
}

export async function readPages<T extends { items: { id: string }[]; nextCursor: string | null }>(
  read: (cursor?: string) => Promise<T>,
  count: number,
) {
  const first = await read();
  let items = first.items;
  let nextCursor = first.nextCursor;
  for (let page = 1; page < count && nextCursor; page++) {
    const next = await read(nextCursor);
    items = mergePage(items, next.items);
    nextCursor = next.nextCursor;
  }
  return { ...first, items, nextCursor };
}

export interface ActivityScope {
  sessionId?: string | null;
  workspaceId?: string | null;
}
export function subscribeAgentData(
  events: WebviewEventsClient,
  refresh: () => void,
  activity: boolean,
  current?: () => ActivityScope[] | undefined,
) {
  const stops = [events.subscribe(agentsChanged, refresh)];
  if (activity) {
    const watch = (event: typeof viewDataEvents.sessionsChanged, field: keyof ActivityScope) =>
      events.subscribe(event, (change) => {
        const ids = change?.type === "changed" && change.resourceIds;
        const items = current?.();
        if (ids && items && !items.some((item) => item[field] && ids.includes(item[field]))) return;
        refresh();
      });
    stops.push(
      watch(viewDataEvents.sessionsChanged, "sessionId"),
      watch(viewDataEvents.workspacesChanged, "workspaceId"),
    );
  }
  return () => {
    for (const stop of stops) stop();
  };
}

export function acknowledgeDraft<T extends object>(current: T | undefined, submitted: T, saved: Partial<T>) {
  return current === submitted ? undefined : current && { ...current, ...saved };
}

// Input is oldest first. Move a conversation to the end when it gets a new turn.
export function groupThreads<T extends { threadId: string }>(items: readonly T[]) {
  const threads = new Map<string, T[]>();
  for (const item of items) {
    const turns = threads.get(item.threadId) ?? [];
    turns.push(item);
    threads.delete(item.threadId);
    threads.set(item.threadId, turns);
  }
  return [...threads.values()];
}
