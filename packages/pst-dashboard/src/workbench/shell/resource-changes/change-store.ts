import { accountEvents, type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import type { RegisterWorkbenchExtensionContributionsInput } from "../../extension-host/host/workbench-extension-host-types";
import type { WorkbenchModuleContext } from "../../model";

type Api = NonNullable<RegisterWorkbenchExtensionContributionsInput["resourceChanges"]>;

type Listener = () => void;
type Target =
  | { kind: "resource"; ref: ResourceRef }
  | { kind: "navigation"; itemId: string; lifetime: AbortController };
type Entry = { target: Target; listeners: Set<Listener>; changed: boolean; generation: number };
const kindKey = (owner: string | undefined, type: string) => JSON.stringify([owner, type]);
const stores = new WeakMap<object, ReturnType<typeof createChangeStore>>();
const registryListeners = new WeakMap<object, Set<Listener>>();
export const subscribeResourceChanges = (owner: object, listener: Listener) => {
  const listeners = registryListeners.get(owner) ?? new Set<Listener>();
  registryListeners.set(owner, listeners);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const notifyRegistration = (owner: object) => {
  for (const listener of registryListeners.get(owner) ?? []) listener();
};
export const resourceChangesFor = (workbench: Pick<WorkbenchModuleContext, "resources">) =>
  stores.get(workbench.resources.store);

export const createChangeStore = (projectId: string, api: Api, providers: { extensionId: string; type: string }[]) => {
  const kinds = new Set(providers.map((k) => kindKey(k.extensionId, k.type)));
  const entries = new Map<string, Entry>();
  const dirty = { resource: new Set<string>(), navigation: new Set<string>() };
  const running = new Set<Target["kind"]>();
  const controller = new AbortController();
  let reader = new AbortController();
  const defaultOwners = new Map<string, string | undefined>();
  for (const p of providers) defaultOwners.set(p.type, defaultOwners.has(p.type) ? undefined : p.extensionId);
  const normalize = (ref: ResourceRef) => ({
    ...ref,
    projectId: ref.projectId ?? projectId,
    extensionId: ref.extensionId ?? defaultOwners.get(ref.type),
  });
  const keyOf = (ref: ResourceRef) => resourceKey(normalize(ref));
  const navigationKey = (itemId: string) => `navigation:${itemId}`;
  const publish = (entry: Entry, changed: boolean) => {
    if (entry.changed === changed) return;
    entry.changed = changed;
    for (const listener of entry.listeners) listener();
  };
  const takePage = (pending: Set<string>, limit: number) => {
    const page = [];
    for (const key of pending) {
      pending.delete(key);
      const entry = entries.get(key);
      if (entry) page.push({ key, entry, generation: entry.generation });
      if (page.length === limit) break;
    }
    return page;
  };
  const readPage = async (page: ReturnType<typeof takePage>, signal: AbortSignal) => {
    const update = ({ key, entry, generation }: (typeof page)[number], changed: boolean) => {
      if (entries.get(key) === entry && entry.generation === generation) publish(entry, changed);
    };
    const first = page[0];
    if (!first) return;
    const { target } = first.entry;
    if (target.kind === "navigation") {
      const request = AbortSignal.any([signal, target.lifetime.signal]);
      const changed = (await api.forNavigationItem?.(projectId, target.itemId, request)) ?? false;
      // A refresh during this walk has already queued the next one. Publish this result meanwhile so
      // frequent session updates cannot keep discarding every completed walk.
      if (entries.get(first.key) === first.entry && !request.aborted) publish(first.entry, changed);
      return;
    }
    const refs = page.flatMap(({ entry }) => (entry.target.kind === "resource" ? [entry.target.ref] : []));
    const result = await api.query(projectId, refs, signal);
    const changed = new Set(result.filter((r) => r.changedSinceSeen).map((r) => keyOf(r.resource)));
    for (const item of page) update(item, changed.has(item.key));
  };
  const drain = async (kind: Target["kind"]) => {
    const pending = dirty[kind];
    try {
      while (pending.size && !controller.signal.aborted) {
        const page = takePage(pending, kind === "resource" ? 50 : 1);
        try {
          await readPage(page, AbortSignal.any([controller.signal, reader.signal]));
        } catch {
          // Keep the last snapshot on failure until its source refreshes or reconnects.
        }
      }
    } finally {
      running.delete(kind);
    }
  };
  const schedule = (kind: Target["kind"]) => {
    if (running.has(kind) || controller.signal.aborted) return;
    running.add(kind);
    queueMicrotask(() => void drain(kind));
  };
  const refresh = (
    matchResource: (key: string, ref: ResourceRef) => boolean = () => true,
    matchNavigation: (itemId: string) => boolean = () => true,
  ) => {
    for (const [key, entry] of entries)
      if (
        entry.target.kind === "resource" ? matchResource(key, entry.target.ref) : matchNavigation(entry.target.itemId)
      ) {
        entry.generation++;
        dirty[entry.target.kind].add(key);
        schedule(entry.target.kind);
      }
  };
  const subscribe = (key: string, target: Target, listener: Listener) => {
    let entry = entries.get(key);
    if (!entry) {
      entry = { target, listeners: new Set(), changed: false, generation: 0 };
      entries.set(key, entry);
      dirty[target.kind].add(key);
      schedule(target.kind);
    }
    entry.listeners.add(listener);
    return () => {
      entry.listeners.delete(listener);
      if (!entry.listeners.size) {
        if (entry.target.kind === "navigation") entry.target.lifetime.abort();
        entries.delete(key);
        dirty[entry.target.kind].delete(key);
      }
    };
  };
  return {
    tracks(ref?: ResourceRef) {
      return (
        !!ref &&
        (!ref.projectId || ref.projectId === projectId) &&
        kinds.has(kindKey(normalize(ref).extensionId, ref.type))
      );
    },
    changed: (ref: ResourceRef) => entries.get(keyOf(ref))?.changed ?? false,
    subscribe(ref: ResourceRef, listener: Listener) {
      return subscribe(keyOf(ref), { kind: "resource", ref: normalize(ref) }, listener);
    },
    navigationChanged: (itemId: string) => entries.get(navigationKey(itemId))?.changed ?? false,
    subscribeNavigation(itemId: string, listener: Listener) {
      if (!api.forNavigationItem) return () => {};
      return subscribe(
        navigationKey(itemId),
        { kind: "navigation", itemId, lifetime: new AbortController() },
        listener,
      );
    },
    refresh,
    resetReader() {
      reader.abort();
      reader = new AbortController();
      for (const entry of entries.values()) publish(entry, false);
      refresh();
    },
    async observe(ref: ResourceRef, receipt: string, signal: AbortSignal) {
      signal = AbortSignal.any([signal, controller.signal, reader.signal]);
      const resource = normalize(ref);
      signal.throwIfAborted();
      await api.acknowledge(projectId, receipt, signal, resource);
      signal.throwIfAborted();
      // The resulting resource-seen-changed event refreshes navigation entries.
      refresh(
        (key) => key === resourceKey(resource),
        () => false,
      );
    },
    dispose() {
      controller.abort();
      reader.abort();
      for (const entry of entries.values()) publish(entry, false);
      entries.clear();
      dirty.resource.clear();
      dirty.navigation.clear();
    },
  };
};

type Registration = Pick<
  RegisterWorkbenchExtensionContributionsInput,
  "projectId" | "workbench" | "resourceChanges" | "subscribeRefreshEvents" | "subscribeRefreshReset"
> & {
  metadata: Pick<RegisterWorkbenchExtensionContributionsInput["metadata"], "resourceChangeProviders"> &
    Partial<Pick<RegisterWorkbenchExtensionContributionsInput["metadata"], "navigationItems" | "statusBarItems">>;
};
export const installResourceChanges = (input: Registration) => {
  if (!input.resourceChanges) return { dispose() {} };
  const providers = input.metadata.resourceChangeProviders ?? [];
  const refreshEvents = new Map(providers.map((k) => [kindKey(k.extensionId, k.type), new Set(k.refreshEvents)]));
  // Native status bar items declare the same unseen activity as navigation items.
  const navigationItems = new Map(
    [...(input.metadata.navigationItems ?? []), ...(input.metadata.statusBarItems ?? [])].map((item) => [
      item.id,
      item,
    ]),
  );
  const navigationEvents = new Set([...navigationItems.values()].flatMap((item) => item.activityRefreshEvents ?? []));
  const owner = input.workbench.resources.store;
  const store = createChangeStore(input.projectId, input.resourceChanges, providers);
  stores.set(owner, store);
  notifyRegistration(owner);
  const events = input.subscribeRefreshEvents?.((event) => {
    if (event.id === accountEvents.changed.id) {
      store.resetReader();
      return;
    }
    const seen = event.id === "pstdio.event.resource-seen-changed";
    if (!seen && !navigationEvents.has(event.id) && !providers.some((k) => k.refreshEvents.includes(event.id))) return;
    const keys = event.resourceKeys ?? (event.resourceKey ? [event.resourceKey] : undefined);
    const ids = event.resourceIds;
    store.refresh(
      (key, ref) => {
        if ((keys && !keys.includes(key)) || (ids && !ids.includes(ref.id))) return false;
        if (seen) return true;
        return refreshEvents.get(kindKey(ref.extensionId, ref.type))?.has(event.id) ?? false;
      },
      (itemId) => {
        if (seen) return true;
        const item = navigationItems.get(itemId);
        if (!item?.activityRefreshEvents?.includes(event.id)) return false;
        // Each walk reads every active resource, so skip row changes that cannot alter unseen activity.
        const fields = item.activityRefreshFields;
        const { changedFields, membership } = event;
        return !fields || !changedFields || !!membership || changedFields.some((field) => fields.includes(field));
      },
    );
  });
  const reset = input.subscribeRefreshReset?.(() => store.refresh());
  return {
    dispose() {
      events?.dispose();
      reset?.dispose();
      store.dispose();
      if (stores.get(owner) === store) {
        stores.delete(owner);
        notifyRegistration(owner);
      }
    },
  };
};
