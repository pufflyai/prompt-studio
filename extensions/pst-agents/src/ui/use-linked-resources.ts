import { viewDataEvents } from "@pstdio/sdk/extensions";
import { QueryClient, useQueries } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { LinkedResource } from "../activity-resources";
import { plannerTicketsChanged } from "../events";
import type { ScreenProps } from "./shared";

export interface Conversation {
  threadId: string;
  sessionId: string;
}

const request = () => Promise.withResolvers<LinkedResource[]>();

/** `null` means the links of that session could not be read. */
type Read = (sessionIds: string[]) => Promise<{ sessionId: string; resources: LinkedResource[] | null }[]>;

/** Combine reads made in the same tick, so a page of threads needs one command. */
export function createResourceReader(read: Read) {
  let waiting = new Map<string, ReturnType<typeof request>>();
  const flush = () => {
    const batch = [...waiting];
    waiting = new Map();
    for (let offset = 0; offset < batch.length; offset += 12) {
      const requests = batch.slice(offset, offset + 12);
      read(requests.map(([id]) => id)).then(
        (rows) => {
          const found = new Map(rows.map((row) => [row.sessionId, row.resources]));
          for (const [id, pending] of requests) {
            const resources = found.get(id);
            if (resources === null) pending.reject(new Error("Could not read the linked resources."));
            else pending.resolve(resources ?? []);
          }
        },
        (error) => {
          for (const [, pending] of requests) pending.reject(error);
        },
      );
    }
  };
  return (sessionId: string) => {
    const pending = waiting.get(sessionId) ?? request();
    if (!waiting.size) queueMicrotask(flush);
    waiting.set(sessionId, pending);
    return pending.promise;
  };
}

/** Run one refresh at a time. Changes that arrive meanwhile share the next one, after a short pause. */
export function createRefresher(refresh: () => Promise<unknown>, pause = 1000) {
  let running = false;
  let changed = false;
  return async () => {
    changed = true;
    if (running) return;
    running = true;
    while (changed) {
      changed = false;
      await refresh().catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
    running = false;
  };
}

/** A first read already in flight can predate the change, and invalidating only joins it. Read once more after it. */
export async function refreshQueries(queries: QueryClient) {
  const loading = queries.isFetching({ predicate: ({ state }) => state.data === undefined });
  await queries.invalidateQueries();
  if (loading) await queries.invalidateQueries();
}

/** Open a page next to Activity, so the conversation stays in view. */
export const besideActivity = (target: LinkedResource["target"]) =>
  target.kind === "page"
    ? { ...target, region: target.region ?? ("side" as const), open: target.open ?? ("preview" as const) }
    : target;

/** A thread can span several sessions. Show each resource once, in link order. */
export function resourcesByThread(
  conversations: Conversation[],
  bySession: ReadonlyMap<string, LinkedResource[] | undefined>,
) {
  const threads = new Map<string, Map<string, LinkedResource>>();
  for (const { threadId, sessionId } of conversations) {
    const thread = threads.get(threadId) ?? new Map<string, LinkedResource>();
    for (const resource of bySession.get(sessionId) ?? []) thread.set(resource.id, resource);
    threads.set(threadId, thread);
  }
  return new Map([...threads].map(([id, resources]) => [id, [...resources.values()]]));
}

/** Loads after the messages. A failed read keeps the last links and never blocks the conversation. */
export function useLinkedResources(
  { client, agentId }: Pick<ScreenProps, "client" | "agentId">,
  runs: { threadId: string; sessionId?: string | null }[],
  sessions: { sessionId: string; turns: { threadId: string }[] }[],
  onError: (cause: unknown) => void,
) {
  const conversations = [
    ...runs.flatMap(({ threadId, sessionId }) => (sessionId ? [{ threadId, sessionId }] : [])),
    ...sessions.flatMap(({ sessionId, turns }) => turns.map(({ threadId }) => ({ threadId, sessionId }))),
  ];
  const [queries] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: Infinity } } }));
  const [read] = useState(() =>
    createResourceReader((sessionIds) => client.commands["ui.activity.resources"]({ agentId, sessionIds })),
  );
  const sessionIds = [...new Set(conversations.map(({ sessionId }) => sessionId))];
  const results = useQueries(
    { queries: sessionIds.map((id) => ({ queryKey: [id], queryFn: () => read(id) })) },
    queries,
  );
  useEffect(() => {
    const refresh = createRefresher(() => refreshQueries(queries));
    const stops = [
      viewDataEvents.resourceAnchorsChanged,
      // Names, status icons and removals of the linked resources themselves.
      viewDataEvents.resourcesChanged,
      plannerTicketsChanged,
    ].map((event) => client.events.subscribe(event, () => void refresh()));
    return () => {
      for (const stop of stops) stop();
    };
  }, [client, queries]);
  return {
    resources: resourcesByThread(conversations, new Map(sessionIds.map((id, index) => [id, results[index].data]))),
    onResource({ target }: LinkedResource) {
      void client.navigation.open(besideActivity(target)).catch(onError);
    },
  };
}
