import type { ResourceActivityEntry, ResourceRef } from "@pstdio/sdk/extensions";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { workbenchText } from "@/workbench/model/shared/localization";
import type { WorkbenchCore } from "../../model";
import type { ResourceActivityBinding } from "../../model/registries/resources/resource-activity";
import { observeTyping, participantId, type TypingNames } from "./activity-typing";
import { observeResourceActivity } from "./observe-resource-activity";
import { readActivityWindow } from "./read-activity-window";
import { type ActivityPost, activityPostEntry, resourceActivityOutbox } from "./resource-activity-outbox";
import { useResourceActivityComposer } from "./use-resource-activity-composer";

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
const mergeEntries = (current: ResourceActivityEntry[], incoming: ResourceActivityEntry[]) =>
  [...new Map([...current, ...incoming].map((entry) => [entry.id, entry])).values()].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
export const useResourceActivity = (
  workbench: WorkbenchCore,
  binding: ResourceActivityBinding,
  resource: ResourceRef,
  visible: boolean,
) => {
  const [capabilities, setCapabilities] = useState<
    NonNullable<Awaited<ReturnType<ResourceActivityBinding["api"]["capabilities"]>>>
  >({});
  const [typing, setTyping] = useState<TypingNames>(new Map());
  const [items, setItems] = useState<ResourceActivityEntry[]>([]);
  const [optimisticResolutions, setOptimisticResolutions] = useState<ReadonlyMap<string, boolean>>(new Map());
  const resolutionWrites = useRef(new Map<string, Promise<void>>());
  const [cursor, setCursor] = useState<string | null>(null);
  const [unresolved, setUnresolved] = useState(0);
  const [error, setError] = useState<string>();
  const alive = useRef(false);
  const window = useRef({ items: [] as ResourceActivityEntry[], cursor: null as string | null });
  const queue = useRef(Promise.resolve());
  const queuedRefresh = useRef<Promise<boolean | undefined> | null>(null);
  const sequence = useRef(0);
  const read = async (more: boolean) => {
    if (!more) queuedRefresh.current = null;
    if (!alive.current) return;
    const request = ++sequence.current;
    const options = more
      ? { cursor: window.current.cursor ?? undefined, count: 50 }
      : { count: Math.max(50, window.current.items.length) };
    try {
      const [page, permission] = await Promise.all([
        readActivityWindow(binding, resource, options),
        binding.api.capabilities(resource),
      ]);
      if (!alive.current || request !== sequence.current) return;
      const next = mergeEntries(window.current.items, page.items);
      window.current = { items: next, cursor: page.nextCursor };
      setItems(next);
      setCapabilities(permission ?? {});
      setCursor(page.nextCursor);
      setUnresolved(page.unresolved);
      setError(undefined);
      return true;
    } catch (error) {
      if (alive.current) setError(errorText(error));
      return false;
    }
  };
  const refresh = (more = false): Promise<boolean | undefined> => {
    // Keep one queued reconciliation, and admit history after any active read.
    // Use the completed window's cursor/count rather than a stale render closure.
    if (!more && queuedRefresh.current) return queuedRefresh.current;
    const run = queue.current.then(() => read(more));
    queue.current = run.then(() => undefined);
    if (!more) queuedRefresh.current = run;
    return run;
  };
  const resolveFinding = (entry: ResourceActivityEntry) => {
    const { id } = entry;
    const resolved = !entry.resolved;
    setOptimisticResolutions((current) => new Map(current).set(id, resolved));
    // Order saves with reads so an older response cannot overwrite a just-saved resolution.
    const save = queue.current.then(async () => {
      const saved = await binding.api.resolve(resource, id, resolved);
      window.current = { ...window.current, items: mergeEntries(window.current.items, [saved]) };
      if (alive.current) setItems(window.current.items);
    });
    queue.current = save.catch(() => {});
    resolutionWrites.current.set(id, save);
    return save.finally(() => {
      if (resolutionWrites.current.get(id) !== save) return;
      resolutionWrites.current.delete(id);
      setOptimisticResolutions((current) => {
        const remaining = new Map(current);
        remaining.delete(id);
        return remaining;
      });
      void refresh();
    });
  };
  const refreshEvent = useEffectEvent(() => refresh());
  useEffect(() => {
    alive.current = true;
    setTyping(new Map());
    if (!visible)
      return () => {
        alive.current = false;
      };
    const controller = new AbortController();
    void refreshEvent();
    void observeResourceActivity(
      binding,
      resource,
      controller.signal,
      () => void refreshEvent(),
      (error) => setError(errorText(error)),
      observeTyping(participantId, controller.signal, setTyping),
    );
    return () => {
      alive.current = false;
      sequence.current++;
      controller.abort();
    };
  }, [binding, visible, resource]);
  const outbox = resourceActivityOutbox(workbench, resource);
  const posts = useSyncExternalStore(outbox.subscribe, outbox.get, outbox.get);
  useEffect(() => {
    if (posts.some((post) => post.entry)) outbox.settle(new Set(items.map((entry) => entry.id)));
  }, [outbox, posts, items]);
  const loaded = optimisticResolutions.size
    ? items.map((entry) => ({ ...entry, resolved: optimisticResolutions.get(entry.id) ?? entry.resolved }))
    : items;
  // Another person may have written the latest comment, so a post shows "You" until a read returns the saved author.
  const author = { type: "user" as const, id: "", name: workbenchText("you") };
  const postsById = new Map<string, ActivityPost>(
    posts.map((post) => [activityPostEntry(post, resource, author).id, post]),
  );
  const composer = useResourceActivityComposer(workbench, binding, resource, {
    onPublished: () => refresh(),
    onAction: () => setError(undefined),
  });
  return {
    ...composer,
    typing,
    composer,
    capabilities,
    items: posts.length
      ? mergeEntries(
          posts.map((post) => activityPostEntry(post, resource, author)),
          loaded,
        )
      : loaded,
    posts: postsById,
    retryPost: (post: ActivityPost) => void outbox.retry(post.input.key).then((entry) => entry && refresh()),
    discardPost: (post: ActivityPost) => outbox.discard(post.input.key),
    resolveFinding,
    cursor,
    unresolved,
    error: composer.error ?? error,
    actionError: composer.error,
    clearError: () => {
      composer.clearError();
      setError(undefined);
    },
    refresh,
    api: binding.api,
    resource,
  };
};
