import { byContributionPriority, normalizeContributionMetadata } from "../../shared/contributions/metadata";
import { createDisposable } from "../../shared/disposable";
import { createWorkbenchStore } from "../../shared/store/workbench-store";
import type {
  CreateTreeRendererRegistryInput,
  RegisteredTreeRendererContribution,
  TreeNode,
  TreeRendererContribution,
  TreeRendererImplementation,
  TreeRendererRefreshListener,
  TreeRendererRegistry,
  TreeRendererState,
  TreeRendererStoreState,
  TreeViewSection,
} from "./tree-renderer-types";
import { treeStateKey } from "./tree-state-scope";

export type * from "./tree-renderer-types";

const createDefaultState = (view: TreeRendererContribution): TreeRendererState => ({
  expandedNodeIds: [...(view.defaultExpandedNodeIds ?? [])],
  expandedSectionIds: [...(view.defaultExpandedSectionIds ?? [])],
});

// New defaults and selection reveals must respect explicit user collapses.
const expandUncollapsedSections = (state: TreeRendererState, sectionIds: readonly string[]) => {
  const missing = [...new Set(sectionIds)].filter(
    (id) => !state.expandedSectionIds.includes(id) && !state.collapsedSectionIds?.includes(id),
  );
  if (missing.length === 0) return state;
  return { ...state, expandedSectionIds: [...state.expandedSectionIds, ...missing] };
};

const toggleId = (ids: string[], id: string, expanded: boolean) => {
  if (expanded) return ids.includes(id) ? ids : [...ids, id];
  return ids.includes(id) ? ids.filter((value) => value !== id) : ids;
};

const expandedState =
  (field: "expandedNodeIds" | "expandedSectionIds", id: string, expanded: boolean) => (state: TreeRendererState) => {
    const ids = toggleId(state[field], id, expanded);
    return ids === state[field] ? state : { ...state, [field]: ids };
  };

const nodeExpansion = (id: string, expanded: boolean) => (state: TreeRendererState) => {
  const next = expandedState("expandedNodeIds", id, expanded)(state);
  const collapsed = state.collapsedNodeIds ?? [];
  const collapsedNodeIds = toggleId(collapsed, id, !expanded);
  return collapsedNodeIds === collapsed ? next : { ...next, collapsedNodeIds };
};

const treeDefaults = (sections: readonly TreeViewSection[]) => {
  const sectionIds: string[] = [];
  const nodeIds: string[] = [];
  const visit = (node: TreeNode) => {
    if (node.defaultExpanded) nodeIds.push(node.id);
    node.children?.forEach(visit);
  };
  for (const section of sections) {
    if (section.defaultExpanded) sectionIds.push(section.id);
    section.nodes.forEach(visit);
  }
  return { sectionIds, nodeIds };
};

const applyDefaults = (sectionIds: string[], nodeIds: string[]) => (state: TreeRendererState) => {
  const next = expandUncollapsedSections(state, sectionIds);
  const missing = nodeIds.filter(
    (key) => !state.collapsedNodeIds?.includes(key) && !state.expandedNodeIds.includes(key),
  );
  return missing.length ? { ...next, expandedNodeIds: [...state.expandedNodeIds, ...missing] } : next;
};

const sectionExpansion = (sectionId: string, expanded: boolean) => (state: TreeRendererState) => {
  const next = expandedState("expandedSectionIds", sectionId, expanded)(state);
  const collapsed = state.collapsedSectionIds ?? [];
  const collapsedSectionIds = toggleId(collapsed, sectionId, !expanded);
  return collapsedSectionIds === collapsed ? next : { ...next, collapsedSectionIds };
};

const persistedStates = (state: TreeRendererStoreState) => ({
  statesByTreeId: Object.fromEntries(
    Object.entries(state.statesByTreeId).map(([id, { loading: _loading, ...tree }]) => [id, tree]),
  ),
});

export const createTreeRendererRegistry = (input: CreateTreeRendererRegistryInput): TreeRendererRegistry => {
  const { rendererRegistry, persistence } = input;
  const persisted = persistence?.getTreeStates();

  const treeStore = createWorkbenchStore<TreeRendererStoreState>({
    name: "workbench.treeRenderers",
    initialState: {
      trees: {},
      statesByTreeId: persisted?.statesByTreeId ?? {},
      refreshKeysByTreeId: {},
    },
  });

  const refreshListeners = new Set<TreeRendererRefreshListener>();
  let implementation: TreeRendererImplementation = () => null;

  const requireTree = (id: string) => {
    const tree = treeStore.getState().trees[id];
    if (!tree) throw new Error(`Tree renderer not registered: ${id}`);
    return tree;
  };

  const ensureState = (id: string, stateScope?: string) => {
    const key = treeStateKey(id, stateScope);
    const current = treeStore.getState();
    const existing = current.statesByTreeId[key];
    if (existing) return existing;

    const tree = current.trees[id];
    if (!tree) throw new Error(`Tree renderer not registered: ${id}`);

    const fresh = createDefaultState(tree);
    treeStore.setState(
      {
        ...current,
        statesByTreeId: { ...current.statesByTreeId, [key]: fresh },
      },
      false,
      "ensureTreeState",
    );
    return fresh;
  };

  const persistStates = () => persistence?.setTreeStates(persistedStates(treeStore.getState()));

  const updateState = (
    id: string,
    update: (state: TreeRendererState) => TreeRendererState,
    action: string,
    stateScope?: string,
  ) => {
    const current = ensureState(id, stateScope);
    const next = update(current);
    if (next === current) return;

    const snapshot = treeStore.getState();
    treeStore.setState(
      {
        ...snapshot,
        statesByTreeId: { ...snapshot.statesByTreeId, [treeStateKey(id, stateScope)]: next },
      },
      false,
      action,
    );
    persistStates();
  };

  const registry: TreeRendererRegistry = {
    treeStore,

    setTreeRendererImplementation(impl) {
      implementation = impl;
    },

    registerTreeRenderer(view, metadata) {
      const snapshot = treeStore.getState();
      if (snapshot.trees[view.id]) throw new Error(`Tree renderer already registered: ${view.id}`);

      const record: RegisteredTreeRendererContribution = {
        ...normalizeContributionMetadata(metadata),
        ...view,
      };
      const persistedState = snapshot.statesByTreeId[view.id];
      const nextState = persistedState
        ? expandUncollapsedSections(persistedState, view.defaultExpandedSectionIds ?? [])
        : createDefaultState(view);

      treeStore.setState(
        {
          ...snapshot,
          trees: { ...snapshot.trees, [view.id]: record },
          statesByTreeId: { ...snapshot.statesByTreeId, [view.id]: nextState },
        },
        false,
        "registerTreeRenderer",
      );

      // Auto-register a widget renderer with the same id so widgets can place
      // this tree via rendererId: view.id. The render fn calls the React-side
      // implementation supplied through setTreeRendererImplementation.
      const rendererDisposable = rendererRegistry.registerRenderer({
        id: view.id,
        render: (rendererInput) => implementation({ ...rendererInput, treeId: view.id }),
      });

      return createDisposable(() => {
        rendererDisposable.dispose();
        const current = treeStore.getState();
        if (current.trees[view.id] !== record) return;
        const { [view.id]: _removed, ...nextTrees } = current.trees;
        const { [view.id]: _removedState, ...nextStates } = current.statesByTreeId;
        const { [view.id]: _removedRefresh, ...nextRefresh } = current.refreshKeysByTreeId;
        treeStore.setState(
          {
            trees: nextTrees,
            statesByTreeId: nextStates,
            refreshKeysByTreeId: nextRefresh,
          },
          false,
          "unregisterTreeRenderer",
        );
        persistStates();
      });
    },

    getTreeRenderer(id) {
      return treeStore.getState().trees[id];
    },

    listTreeRenderers() {
      return Object.values(treeStore.getState().trees).sort(byContributionPriority);
    },

    async getBody(id, ctx = {}) {
      return await requireTree(id).getBody({
        ...ctx,
        state: registry.getTreeState(id, ctx.stateScope),
        refresh: () => registry.refresh(id),
        setSelectedNode: (nodeId) => registry.setSelectedNode(id, nodeId, ctx.stateScope),
      });
    },

    async getHeader(id, ctx = {}) {
      const tree = requireTree(id);
      if (!tree.getHeader) return [];
      return await tree.getHeader({
        ...ctx,
        state: registry.getTreeState(id, ctx.stateScope),
        refresh: () => registry.refresh(id),
        setSelectedNode: (nodeId) => registry.setSelectedNode(id, nodeId, ctx.stateScope),
      });
    },

    async getFooter(id, ctx = {}) {
      const tree = requireTree(id);
      if (!tree.getFooter) return [];
      return await tree.getFooter({
        ...ctx,
        state: registry.getTreeState(id, ctx.stateScope),
        refresh: () => registry.refresh(id),
        setSelectedNode: (nodeId) => registry.setSelectedNode(id, nodeId, ctx.stateScope),
      });
    },

    async getChildren(id, node, ctx = {}) {
      return await requireTree(id).getChildren(node, {
        ...ctx,
        state: registry.getTreeState(id, ctx.stateScope),
        refresh: () => registry.refresh(id),
        setSelectedNode: (nodeId) => registry.setSelectedNode(id, nodeId, ctx.stateScope),
      });
    },

    getTreeState(id, stateScope) {
      const { statesByTreeId } = treeStore.getState();
      const state = statesByTreeId[treeStateKey(id, stateScope)] ?? createDefaultState(requireTree(id));
      return {
        expandedNodeIds: [...state.expandedNodeIds],
        expandedSectionIds: [...state.expandedSectionIds],
        selectedNodeId: state.selectedNodeId,
        loading: statesByTreeId[id]?.loading,
      };
    },

    setNodeExpanded(id, nodeId, expanded, stateScope) {
      requireTree(id);
      updateState(id, nodeExpansion(nodeId, expanded), "setNodeExpanded", stateScope);
    },
    setSectionExpanded(id, sectionId, expanded, stateScope) {
      requireTree(id);
      updateState(id, sectionExpansion(sectionId, expanded), "setSectionExpanded", stateScope);
    },

    expandDefaults(id, sections, stateScope) {
      const { sectionIds, nodeIds } = treeDefaults(sections);
      if (!sectionIds.length && !nodeIds.length) return;
      updateState(id, applyDefaults(sectionIds, nodeIds), "expandDefaults", stateScope);
    },
    expandSections(id, sectionIds, stateScope) {
      if (sectionIds.length === 0) return;
      updateState(id, (state) => expandUncollapsedSections(state, sectionIds), "expandSections", stateScope);
    },

    setSelectedNode(id, nodeId, stateScope) {
      requireTree(id);
      updateState(
        id,
        (state) => {
          if (state.selectedNodeId === nodeId) return state;
          return { ...state, selectedNodeId: nodeId };
        },
        "setSelectedNode",
        stateScope,
      );
    },

    setLoading(id, loading) {
      requireTree(id);
      const current = ensureState(id);
      if (current.loading === loading) return;

      const snapshot = treeStore.getState();
      treeStore.setState(
        {
          ...snapshot,
          statesByTreeId: { ...snapshot.statesByTreeId, [id]: { ...current, loading } },
        },
        false,
        "setLoading",
      );
    },

    refresh(id, refresh) {
      requireTree(id);
      const snapshot = treeStore.getState();
      const current = snapshot.refreshKeysByTreeId[id] ?? 0;
      treeStore.setState(
        {
          ...snapshot,
          refreshKeysByTreeId: { ...snapshot.refreshKeysByTreeId, [id]: current + 1 },
        },
        false,
        "refreshTreeRenderer",
      );
      const event = { ...refresh, treeId: id };
      for (const listener of refreshListeners) listener(event);
    },

    onDidRefresh(listener) {
      refreshListeners.add(listener);
      return createDisposable(() => {
        refreshListeners.delete(listener);
      });
    },
  };
  return registry;
};
