import { useEffect, useState, useSyncExternalStore } from "react";
import type { TreeNode, TreeRendererState, WorkbenchCore } from "../../model";
import { getRendererReadCache } from "../../model/registries/views/renderer-read-registry";
import { getTreePageOwner, type PagedTreeData, type TreePageIdentity } from "./tree-page-owner";
import { treeSections } from "./tree-pages";
import { previewTreeResources } from "./tree-resource-preview";
import type { LoadedTreeData } from "./tree-view-load";

const NO_PREVIEWS = new Map();
const NO_SUBSCRIPTION = () => () => {};
const NO_SNAPSHOT = () => undefined;

const bindOwner = (
  key: string,
  presentationKey: string,
  workbench: WorkbenchCore,
  identity: TreePageIdentity,
  snapshot: unknown,
) => {
  const cache = getRendererReadCache(workbench.views.reads);
  if (snapshot === undefined || cache.get(identity)?.query.getSnapshot().data !== snapshot) return;
  const owner = getTreePageOwner(cache, identity);
  if (!owner) return;
  return { key, presentationKey, owner, subscribe: (listener: () => void) => owner.attach(listener, cache) };
};

export const useTreePages = (
  workbench: WorkbenchCore,
  identity: TreePageIdentity,
  presentationKey: string,
  tree: PagedTreeData,
  snapshot: unknown,
  loading: boolean,
  state: TreeRendererState,
) => {
  const key = JSON.stringify(identity);
  const [current, setCurrent] = useState<ReturnType<typeof bindOwner>>();
  // Query identity controls ownership. Tree callbacks and progressive values do not create new owners.
  // biome-ignore lint/correctness/useExhaustiveDependencies: A settled root first becomes available after useRendererRead's commit.
  useEffect(() => {
    if (loading) return;
    const next = bindOwner(key, presentationKey, workbench, identity, snapshot);
    if (next) setCurrent(next);
  }, [workbench, key, presentationKey, loading, snapshot]);
  // Refreshes retain the accepted page projection, including lazily loaded children.
  // A different resource/filter starts clean and cannot inherit another tree's rows.
  const binding = current?.presentationKey === presentationKey ? current : undefined;
  const result = useSyncExternalStore(
    binding?.subscribe ?? NO_SUBSCRIPTION,
    binding?.owner.sections ?? NO_SNAPSHOT,
    NO_SNAPSHOT,
  );
  useEffect(() => {
    if (loading || current?.key !== key || !current.owner) return;
    current.owner.accept(tree, snapshot);
  }, [current, key, tree, snapshot, loading]);
  const visible = result ?? {
    body: previewTreeResources(tree.body, tree.children, NO_PREVIEWS),
    header: previewTreeResources(tree.header, tree.children, NO_PREVIEWS),
    footer: previewTreeResources(tree.footer, tree.children, NO_PREVIEWS),
  };
  useEffect(() => {
    if (!loading && current?.key === key) void current.owner?.revalidate(visiblePageKeys(visible, state));
  }, [current, key, loading, visible, state]);
  return {
    header: treeSections(visible.header),
    body: treeSections(visible.body),
    footer: treeSections(visible.footer),
    loadChildren: (id: string, load: (node: TreeNode, signal: AbortSignal) => Promise<TreeNode[]>, retry?: boolean) =>
      current?.key === key ? (current.owner?.loadChildren(id, load, retry) ?? Promise.resolve()) : Promise.resolve(),
  };
};

const visiblePageKeys = (tree: LoadedTreeData, state: TreeRendererState) => {
  const keys = new Set<string>();
  const nodes = (items: TreeNode[]) => {
    for (const node of items) {
      if (node.collapsible !== false && !state.expandedNodeIds.includes(node.id)) continue;
      keys.add(`node:${node.id}`);
      nodes(node.children ?? []);
    }
  };
  for (const section of [...tree.body, ...tree.header, ...tree.footer]) {
    if (section.collapsible !== false && section.label !== undefined && !state.expandedSectionIds.includes(section.id))
      continue;
    keys.add(`section:${section.id}`);
    nodes(section.nodes);
  }
  return keys;
};
