import { type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import { createDisposable, type Disposable } from "../../shared/disposable";
import { createWorkbenchStore, type WorkbenchStore } from "../../shared/store/workbench-store";
import type { NavigationTargetHref } from "../navigation/navigation-registry";

export const resourcePickerLimit = 20;

export const limitResourceTypes = <T>(
  entries: readonly T[],
  typeOf: (entry: T) => string,
  limit = resourcePickerLimit,
  counts = new Map<string, number>(),
) => {
  return entries.filter((entry) => {
    const type = typeOf(entry);
    const count = counts.get(type) ?? 0;
    if (count >= limit) return false;
    counts.set(type, count + 1);
    return true;
  });
};

export interface CommandPaletteResourceQueryContext {
  /** Identity of the open search. Only that presentation may reuse live results on a transient failure. */
  liveScope?: object;
  query: string;
  limit: number;
  signal?: AbortSignal;
  resourceType?: string;
  page?: { cursors?: ReadonlyMap<string, string>; next: Map<string, string>; requireComplete?: boolean };
  /**
   * Receives every group as soon as one provider answers. Providers still waiting
   * show their last results for the same query, so a slow provider never hides the others.
   */
  onProgress?(groups: CommandPaletteResourceProviderResult[]): void;
}

// A single dynamic palette result. `activate` is supplied by whoever registers the
// provider (e.g. the extension host running a command or opening a resource), keeping
// this registry free of command/resource execution concerns.
export interface CommandPaletteResourceResult {
  id: string;
  resource?: ResourceRef;
  target?: NavigationTargetHref;
  label: string;
  description?: string;
  icon?: string;
  indicator?: { icon: string; color?: string; label?: string };
  keywords?: string[];
  group?: string;
  activate(): void | Promise<void>;
}

export interface CommandPaletteResourceProvider {
  id: string;
  /** Provider authority for scoped invalidation. Omitted by legacy providers with unknown ownership. */
  extensionId?: string;
  title: string;
  resourceKind?: string;
  refreshEventIds?: string[];
  query(context: CommandPaletteResourceQueryContext): Promise<readonly CommandPaletteResourceResult[]>;
}

export interface CommandPaletteResourceProviderResult {
  providerId: string;
  title: string;
  results: readonly CommandPaletteResourceResult[];
}

export interface CommandPaletteResourceRegistryStoreState {
  providers: Record<string, CommandPaletteResourceProvider>;
  // Bumped to ask the palette to re-query providers (e.g. after a refresh event).
  refreshToken: number;
}

interface RecentResources {
  list(): ResourceRef[];
  resolve(refs: ResourceRef[], signal?: AbortSignal): Promise<CommandPaletteResourceResult[]>;
}
export interface CommandPaletteResourceRegistry {
  store: WorkbenchStore<CommandPaletteResourceRegistryStoreState>;
  recentFirst<T extends { resource: ResourceRef }>(entries: readonly T[]): readonly T[];
  registerRecentResources(read: RecentResources): Disposable;
  registerProvider(provider: CommandPaletteResourceProvider): Disposable;
  listProviders(): CommandPaletteResourceProvider[];
  queryProviders(context: CommandPaletteResourceQueryContext): Promise<CommandPaletteResourceProviderResult[]>;
  refresh(): void;
}

// Only reuse available destinations from the same owner and kind. Prefer
// current provider data when an item appears in both lists.
const withRecent = async (
  live: readonly CommandPaletteResourceResult[],
  provider: CommandPaletteResourceProvider,
  recent: RecentResources,
  refs: ResourceRef[],
  signal?: AbortSignal,
) => {
  const keys = new Map(live.flatMap((item) => (item.resource ? [[resourceKey(item.resource), item] as const] : [])));
  const owners = new Set(
    live.flatMap(({ resource }) => (resource && resource.type === provider.resourceKind ? [resource.extensionId] : [])),
  );
  const entries = refs.filter((ref) => ref.type === provider.resourceKind && owners.has(ref.extensionId));
  const missing = entries.filter((ref) => !keys.has(resourceKey(ref)));
  if (missing.length) {
    const resolved = await recent.resolve(missing, signal).catch(() => []);
    for (const item of resolved)
      if (item.resource && item.resource.metadata?.archived !== true) keys.set(resourceKey(item.resource), item);
  }
  const first = new Set(entries.flatMap((ref) => keys.get(resourceKey(ref)) ?? []));
  return [...first, ...live.filter((item) => !first.has(item))];
};

const isLiveGroup = (group: CommandPaletteResourceProviderResult) =>
  group.results.some((item) => item.target && item.indicator);

const queryProvider = async (
  provider: CommandPaletteResourceProvider,
  context: CommandPaletteResourceQueryContext,
  recent: { read: RecentResources; refs: ResourceRef[] } | undefined,
  retainedGroups: WeakMap<CommandPaletteResourceProvider, CommandPaletteResourceProviderResult> | undefined,
): Promise<[CommandPaletteResourceProviderResult, fresh: boolean]> => {
  try {
    const live = await provider.query(context);
    const results =
      recent && provider.resourceKind && live.length
        ? await withRecent(live, provider, recent.read, recent.refs, context.signal)
        : live;
    return [{ providerId: provider.id, title: provider.title, results }, true];
  } catch (error) {
    // Binding a typed shorthand requires proving that there is no second match.
    if (context.page?.requireComplete) throw error;
    // Error isolation: a failing provider must not blank the palette or break peers.
    return [retainedGroups?.get(provider) ?? { providerId: provider.id, title: provider.title, results: [] }, false];
  }
};

// Recent first pages per query, shown while their providers answer again.
const recentQueryLimit = 32;

export const createCommandPaletteResourceRegistry = (): CommandPaletteResourceRegistry => {
  const store = createWorkbenchStore<CommandPaletteResourceRegistryStoreState>({
    name: "workbench.commandPaletteResources",
    initialState: { providers: {}, refreshToken: 0 },
  });

  const previous = new WeakMap<
    object,
    { query: string; groups: WeakMap<CommandPaletteResourceProvider, CommandPaletteResourceProviderResult> }
  >();
  let readRecent: RecentResources | undefined;
  const answered = new Map<string, WeakMap<CommandPaletteResourceProvider, CommandPaletteResourceProviderResult>>();
  const limitGroups = (groups: readonly CommandPaletteResourceProviderResult[], limit: number) => {
    const counts = new Map<string, number>();
    return groups.map((group) => ({
      ...group,
      results: limitResourceTypes(
        group.results,
        () => store.getState().providers[group.providerId]?.resourceKind ?? group.providerId,
        limit,
        counts,
      ),
    }));
  };
  // Only a first page can stand in for itself. Later pages and complete lookups always wait.
  const earlierAnswers = (context: CommandPaletteResourceQueryContext) => {
    if (!context.onProgress || context.page?.cursors || context.page?.requireComplete) return;
    const key = JSON.stringify([context.resourceType ?? "", context.query]);
    const earlier = answered.get(key) ?? new WeakMap();
    answered.delete(key);
    answered.set(key, earlier);
    if (answered.size > recentQueryLimit) answered.delete(answered.keys().next().value!);
    return earlier;
  };
  return {
    store,
    recentFirst(entries) {
      const ranks = new Map((readRecent?.list() ?? []).map((item, i) => [resourceKey(item), i]));
      if (!ranks.size) return entries;
      const rank = (resource: ResourceRef) => ranks.get(resourceKey(resource)) ?? ranks.size;
      return [...entries].sort((a, b) => rank(a.resource) - rank(b.resource));
    },
    registerRecentResources(read) {
      readRecent = read;
      return createDisposable(() => {
        if (readRecent === read) readRecent = undefined;
      });
    },

    registerProvider(provider) {
      const snapshot = store.getState();
      if (snapshot.providers[provider.id]) {
        throw new Error(`Command palette resource provider already registered: ${provider.id}`);
      }

      // A changed provider set changes the results, so an open palette lists again.
      store.setState(
        {
          ...snapshot,
          providers: { ...snapshot.providers, [provider.id]: provider },
          refreshToken: snapshot.refreshToken + 1,
        },
        false,
        "registerProvider",
      );

      return createDisposable(() => {
        const current = store.getState();
        if (current.providers[provider.id] !== provider) return;
        const { [provider.id]: _removed, ...rest } = current.providers;
        store.setState(
          { ...current, providers: rest, refreshToken: current.refreshToken + 1 },
          false,
          "unregisterProvider",
        );
      });
    },

    listProviders() {
      return Object.values(store.getState().providers);
    },

    async queryProviders(context) {
      const providers = Object.values(store.getState().providers).filter(
        (provider) =>
          (!context.resourceType || provider.resourceKind === context.resourceType) &&
          (!context.page?.cursors || context.page.cursors.has(provider.id)),
      );
      const recent = !context.query.trim() && !context.page && !context.resourceType ? readRecent : undefined;
      const refs = recent?.list() ?? [];
      const cache = context.liveScope ? previous.get(context.liveScope) : undefined;
      const retainedGroups = cache?.query === context.query ? cache.groups : undefined;
      const next = new WeakMap<CommandPaletteResourceProvider, CommandPaletteResourceProviderResult>();
      const earlier = earlierAnswers(context);
      const slots = providers.map(
        (provider) => earlier?.get(provider) ?? { providerId: provider.id, title: provider.title, results: [] },
      );
      const report = () => {
        if (earlier && !context.signal?.aborted) context.onProgress?.(limitGroups(slots, context.limit));
      };
      if (slots.some((group) => group.results.length)) report();
      const groups = await Promise.all(
        providers.map(async (provider, index) => {
          const [group, fresh] = await queryProvider(
            provider,
            context,
            recent && { read: recent, refs },
            retainedGroups,
          );
          if (fresh && isLiveGroup(group)) next.set(provider, group);
          if (!fresh && group.results.length) next.set(provider, group);
          if (fresh && !context.signal?.aborted) earlier?.set(provider, group);
          slots[index] = group;
          report();
          return group;
        }),
      );
      if (context.page?.requireComplete) return groups;
      if (context.liveScope && !context.signal?.aborted)
        previous.set(context.liveScope, { query: context.query, groups: next });
      return limitGroups(groups, context.limit);
    },

    refresh() {
      const snapshot = store.getState();
      store.setState({ ...snapshot, refreshToken: snapshot.refreshToken + 1 }, false, "refresh");
    },
  };
};
