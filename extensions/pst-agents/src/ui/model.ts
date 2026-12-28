import { viewDataEvents, type WebviewEventsClient } from "@pstdio/sdk/extensions";
import { agentsChanged, plannerTicketsChanged } from "../events";
import { withFreshCursor } from "../query-cursor";
import type { ActivityTurn } from "./activity-view";

export function mergePage<T extends { id: string }>(fresh: readonly T[], retained: readonly T[]) {
  const ids = new Set(fresh.map((item) => item.id));
  return [...fresh, ...retained.filter((item) => !ids.has(item.id))];
}

export function errorMessage(cause: unknown) {
  if (cause instanceof Error) return cause.message.trim() || "Something went wrong. Try again.";
  return String(cause).trim() || "Error";
}

export function createLoader<T>(
  read: () => Promise<T>,
  subscribe: (
    refresh: (ids?: string[]) => void,
    current: () => T | undefined,
  ) => (() => void) & { loaded?: () => void },
  patch?: (data: T, ids: string[]) => Promise<T>,
) {
  let state: { data?: T; error?: string; loading: boolean } = { loading: true };
  let generation = 0;
  let stopped = false;
  const listeners = new Set<() => void>();
  const publish = () => {
    for (const listener of listeners) listener();
  };
  let loaded: (() => void) | undefined;
  let queued = false;
  let paging = false;
  const current = (request: number) => !stopped && request === generation;
  const refresh = async (ids?: string[]) => {
    queued = false;
    const request = ++generation;
    state = { ...state, loading: true, error: undefined };
    publish();
    try {
      const data = await (ids && state.data && patch ? patch(state.data, ids) : read());
      if (current(request)) state = { data, loading: false };
    } catch (error) {
      if (current(request))
        state = {
          ...state,
          error: errorMessage(error),
          loading: false,
        };
    }
    if (current(request)) {
      publish();
      if (queued) void refresh();
      else loaded?.();
    }
  };
  const invalidate = async (ids?: string[]) => {
    if (state.loading && state.data) {
      queued = true;
      return;
    }
    await refresh(ids);
  };
  return {
    invalidate,
    beginPage() {
      paging = true;
      return () => {
        paging = false;
        if (!stopped && !state.loading) loaded?.();
      };
    },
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
        (ids) => {
          void invalidate(ids);
        },
        () => (state.loading || paging ? undefined : state.data),
      );
      loaded = stop.loaded;
      void refresh();
      return () => {
        stopped = true;
        generation++;
        stop();
      };
    },
    refresh: () => refresh(),
    replaceData(data: T) {
      if (stopped) return;
      generation++;
      state = { data, loading: false };
      publish();
    },
  };
}

export function readPages<T extends { items: { id: string }[]; nextCursor: string | null }>(
  read: (cursor?: string) => Promise<T>,
  count: number,
  previous?: T,
) {
  return withFreshCursor(async (restart) => {
    const retained = restart ? undefined : previous;
    const first = retained ?? (await read());
    let { items, nextCursor } = first;
    for (let page = retained ? count - 1 : 1; page < count && nextCursor; page++) {
      const next = await read(nextCursor);
      items = mergePage(items, next.items);
      nextCursor = next.nextCursor;
    }
    return { ...first, items, nextCursor };
  });
}

export async function refreshRows<T extends { items: { id: string }[] }>(
  data: T,
  ids: string[],
  read: (ids: string[]) => Promise<T["items"]>,
  membership?: "sessions",
) {
  const updates = new Map<string, T["items"][number]>();
  for (let offset = 0; offset < ids.length; offset += 12) {
    for (const row of await read(ids.slice(offset, offset + 12))) updates.set(row.id, row);
  }
  if (membership === "sessions") {
    const changed = new Set(ids);
    return { ...data, items: [...updates.values(), ...data.items.filter((row) => !changed.has(row.id))] };
  }
  return { ...data, items: data.items.map((row) => updates.get(row.id) ?? row) };
}

export interface ActivityScope {
  id: string;
  sessionId?: string | null;
  workspaceId?: string | null;
}
export function subscribeAgentData(
  events: WebviewEventsClient,
  refresh: (ids?: string[]) => void,
  activity: boolean | "sessions",
  current?: () => ActivityScope[] | undefined,
) {
  const stops = [events.subscribe(agentsChanged, () => refresh())];
  const pending = { sessionId: new Set<string>(), workspaceId: new Set<string>() };
  const loaded = () => {
    const items = current?.();
    if (!items || !(pending.sessionId.size || pending.workspaceId.size)) return;
    // A changed session may have just joined Supervisor or moved up from an older page.
    // The host checks membership for each ID before returning its messages.
    if (activity === "sessions") {
      const ids = [...pending.sessionId];
      pending.sessionId.clear();
      if (ids.length) refresh(ids);
      return;
    }
    const matches = items.filter(
      (item) =>
        (item.sessionId && pending.sessionId.has(item.sessionId)) ||
        (item.workspaceId && pending.workspaceId.has(item.workspaceId)),
    );
    pending.sessionId.clear();
    pending.workspaceId.clear();
    if (matches.length) refresh(matches.map((item) => item.id));
  };
  if (activity) {
    stops.push(events.subscribe(plannerTicketsChanged, () => refresh()));
    const watch = (event: typeof viewDataEvents.sessionsChanged, field: keyof typeof pending) =>
      events.subscribe(event, (change) => {
        const ids = change?.type === "changed" && change.resourceIds;
        if (!ids || !current) return refresh();
        for (const id of ids) pending[field].add(id);
        loaded();
      });
    stops.push(watch(viewDataEvents.sessionsChanged, "sessionId"));
    if (activity === "sessions") stops.push(events.subscribe(viewDataEvents.resourceAnchorsChanged, () => refresh()));
    else stops.push(watch(viewDataEvents.workspacesChanged, "workspaceId"));
  }
  return Object.assign(
    () => {
      for (const stop of stops) stop();
    },
    { loaded },
  );
}

export function acknowledgeDraft<T extends object>(current: T | undefined, submitted: T, saved: Partial<T>) {
  return current === submitted ? undefined : current && { ...current, ...saved };
}

// Threads keep the order they started in. Their first message may be on an older page, so each turn carries that time.
export function groupThreads<T extends { threadId: string; threadCreatedAt: string }>(items: readonly T[]) {
  const threads = new Map<string, T[]>();
  for (const item of items) {
    const turns = threads.get(item.threadId) ?? [];
    turns.push(item);
    threads.set(item.threadId, turns);
  }
  return [...threads.values()].sort(
    ([a], [b]) => Date.parse(a.threadCreatedAt) - Date.parse(b.threadCreatedAt) || a.threadId.localeCompare(b.threadId),
  );
}

// A scoped refresh or pagination retains unchanged row objects. Keep their
// requests, including pending ones, until those rows leave the loaded window.
export function createReplyLoader<Row extends { id: string }, Answer>(
  read: (ids: string[]) => Promise<{ answer: Answer }[]>,
) {
  const replies = new WeakMap<Row, Promise<Answer>>();
  return (rows: Row[]) => {
    const missing = rows.filter((row) => !replies.has(row));
    for (let i = 0; i < missing.length; i += 12) {
      const batch = missing.slice(i, i + 12);
      const request = read(batch.map((row) => row.id));
      batch.forEach((row, index) => {
        replies.set(
          row,
          request
            .then((result) => result[index].answer)
            .catch((error) => {
              replies.delete(row);
              throw error;
            }),
        );
      });
    }
    return rows.map((row) => replies.get(row)!);
  };
}

export function mergeActivity(runs: ActivityTurn[], sessions: { turns: ActivityTurn[] }[]) {
  return [...runs.slice().reverse(), ...sessions.flatMap((session) => session.turns)].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
}

export interface PendingMessage {
  /** Identifies this message across attempts. */
  key: string;
  /** Belongs to this message alone. A retry reuses it, so a message that did arrive is not sent twice. */
  requestKey: string;
  /** The ID its run has or will have. */
  id: string;
  threadId?: string;
  /** What the person typed. Empty for files alone. */
  draft: string;
  prompt: string;
  files: File[];
  createdAt: number;
  /** Why the last attempt failed. */
  error?: string;
  /** Supervisor turned the request down. Sending again needs a new request. */
  refused?: boolean;
  /** The request went out and nothing has confirmed yet that no run was saved for it. */
  uncertain?: boolean;
}

/** A saved run whose message has not reached a session. */
export const isUndelivered = (status: string) => status === "refused" || status === "receipt-unavailable";

// Show messages that are still being sent at the end of their thread, as if they had already arrived.
export function withPending(saved: ActivityTurn[], pending: readonly PendingMessage[], queryThread?: string) {
  if (!pending.length) return saved;
  // A conversation that no longer takes replies has no field to edit in.
  const hasField = (threadId: string, replyTo?: string) =>
    !replyTo || saved.some((item) => item.threadId === threadId && item.canReply);
  const byId = new Map(pending.map((message) => [message.id, message]));
  const items = saved.map((item): ActivityTurn => {
    const message = byId.get(item.id);
    if (!message || !isUndelivered(item.status)) return item;
    const sendKey = message.key;
    // The run is saved before its session accepts it. That is not a problem to report yet.
    if (!message.error) return { ...item, sendKey, status: "submitting", needsResolution: false };
    // An unconfirmed message may still have arrived, so it can only be sent again as it is.
    const canEdit = item.status === "refused" && hasField(item.threadId, message.threadId);
    return { ...item, sendKey, unsent: message.error, canEdit };
  });
  const known = new Set(items.map((item) => item.id));
  const threadStarts = new Map(items.map((item) => [item.threadId, item.threadCreatedAt]));
  // The device that saves the message can have a different clock. New threads still belong last.
  let latest = Math.max(0, ...items.map((item) => Date.parse(item.threadCreatedAt)));
  for (const { key, id, threadId, prompt, files, createdAt, error, uncertain } of pending) {
    if (known.has(id) || (threadId ? !threadStarts.has(threadId) : queryThread)) continue;
    latest = Math.max(latest + 1, createdAt);
    items.push({
      id,
      sendKey: key,
      unsent: error,
      canEdit: !uncertain && hasField(threadId ?? id, threadId),
      threadId: threadId ?? id,
      threadCreatedAt: (threadId && threadStarts.get(threadId)) || new Date(latest).toISOString(),
      actor: { name: "You" },
      createdAt: new Date(createdAt).toISOString(),
      markdown: prompt,
      attachments: files,
      status: "submitting",
      answer: null,
      actions: [],
      startsSession: false,
      canReply: false,
      canOpen: false,
      needsResolution: false,
    });
  }
  return items;
}
