import { viewDataEvents, type WebviewEventsClient } from "@pstdio/sdk/extensions";
import { agentsChanged } from "../events";

export function mergePage<T extends { id: string }>(fresh: readonly T[], retained: readonly T[]) {
  const ids = new Set(fresh.map((item) => item.id));
  return [...fresh, ...retained.filter((item) => !ids.has(item.id))];
}

type Attachment = { fileId: string; name: string };
type Task = { key: string; prompt: string; threadId?: string; attachments?: Attachment[] };

function takeAttempt(failed: Task[], prompt: string, threadId: string | undefined, attachments: Attachment[]) {
  const index = failed.findIndex(
    (task) => task.prompt === prompt && JSON.stringify(task.attachments ?? []) === JSON.stringify(attachments),
  );
  const retry = index >= 0 ? failed.splice(index, 1)[0] : undefined;
  const task = retry ?? {
    key: crypto.randomUUID(),
    prompt,
    threadId,
    ...(attachments.length ? { attachments } : {}),
  };
  return { task, retry };
}

export function createTaskSender<T extends { requestId?: string; status?: string }>(
  submit: (input: Task) => Promise<T>,
  refresh?: () => Promise<void>,
) {
  const attempts = new Map<string | undefined, Task[]>();
  function retireReplacedDrafts(threadId: string | undefined, failed: Task[], retry?: Task) {
    // Preserve other retries and failures that arrived while this draft was in flight.
    if (!retry && attempts.get(threadId) === failed) attempts.delete(threadId);
  }
  let starting = false;
  return async (prompt: string, enabled: boolean, threadId?: string, attachments: Attachment[] = []) => {
    if (!enabled) throw new Error("Turn Supervisor On to submit this draft.");
    if (!threadId && starting) return;
    const failed = attempts.get(threadId) ?? [];
    const { task, retry } = takeAttempt(failed, prompt, threadId, attachments);
    if (!threadId) starting = true;
    const retain = () => attempts.set(threadId, (attempts.get(threadId) ?? []).concat(task));
    try {
      const result = await submit(task);
      if (!result.requestId) {
        if (result.status !== "refused") retain();
        return result;
      }
      retireReplacedDrafts(threadId, failed, retry);
      void refresh?.();
      return result;
    } catch (error) {
      retain();
      throw error;
    } finally {
      if (!threadId) starting = false;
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

export function createLoader<T>(read: () => Promise<T>, subscribe: (refresh: () => void) => () => void) {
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
      const stop = subscribe(() => {
        void refresh();
      });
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

export function subscribeAgentData(events: WebviewEventsClient, refresh: () => void, activity: boolean) {
  const stops = [
    agentsChanged,
    ...(activity ? [viewDataEvents.sessionsChanged, viewDataEvents.workspacesChanged] : []),
  ].map((event) => events.subscribe(event, refresh));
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
