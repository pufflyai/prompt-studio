import type { PageLocation, ResourceRef } from "@pstdio/sdk/extensions";
import {
  getNavigationTreeNodeSource,
  setNavigationTreeNodeSource,
} from "../../registries/navigation/navigation-tree-node-source";
import { mergeNavigationTreePages } from "../../registries/navigation/navigation-tree-pages";
import { ownerId } from "../../registries/navigation/navigation-tree-projection";
import type { NavigationTreeRegistry, NavigationTreeSlot } from "../../registries/navigation/navigation-tree-registry";
import type { WorkbenchPageContribution } from "../../registries/pages/page-registry";
import type { TreeNode, TreeViewSection } from "../../registries/renderers/tree-renderer-types";
import { settleReadBatch } from "../../registries/views/settle-read-batch";
import { resolveNavigationLevels } from "./navigation-level";
import { resourceNavigationStateScope } from "./navigation-tree-state-scope";

interface LevelNavigationHost {
  modes: { getActiveModeId(): string | undefined };
  pages: {
    store: {
      getState(): {
        projectId?: string;
        location?: PageLocation;
        navigationLocation?: PageLocation | null;
        pages: Readonly<Record<string, WorkbenchPageContribution>>;
      };
    };
  };
  navigationTrees: NavigationTreeRegistry;
  getPrimaryResource(): ResourceRef | undefined;
}

// Each level read lists its enclosing rows again. A row the enclosing level kept keeps its pinned copy, so the tree
// skips rendering it.
const pinnedCopies = new WeakMap<TreeNode, TreeNode>();
const pinnedOnly = (sections: TreeViewSection[]) =>
  sections
    .filter((section) => section.nodes.length > 0)
    .map((section) => ({
      ...section,
      nextPage: undefined,
      nodes: section.nodes.map((node) => {
        const copied = pinnedCopies.get(node);
        if (copied) return copied;
        const pinned = { ...node, pinnedOnly: true };
        const source = getNavigationTreeNodeSource(node);
        if (source) setNavigationTreeNodeSource(pinned, source);
        pinnedCopies.set(node, pinned);
        return pinned;
      }),
    }));

// Owners can share a section id, such as the navigation root. The first owner keeps its section settings.
const mergeSections = (sections: TreeViewSection[]) => {
  const merged = new Map<string, TreeViewSection>();
  for (const section of sections) {
    const current = merged.get(section.id);
    merged.set(
      section.id,
      current
        ? {
            ...current,
            nodes: [...current.nodes, ...section.nodes],
            nextPage: mergeNavigationTreePages(current.nextPage, section.nextPage),
          }
        : section,
    );
  }
  return [...merged.values()];
};

// Composes one navigation tree from the active mode and every open Sidenav level.
export const createLevelNavigation = (host: LevelNavigationHost) => {
  // The mode and every open level, from the outermost to the innermost.
  const queries = () => {
    const modeId = host.modes.getActiveModeId();
    if (!modeId) return [];
    const state = host.pages.store.getState();
    const levels = resolveNavigationLevels({
      location: state.location,
      navigationLocation: state.navigationLocation,
      pages: Object.values(state.pages),
      navigationTrees: host.navigationTrees,
    });
    const modeOwner = host.navigationTrees.resolveOwner("mode", modeId) ?? {
      kind: "mode" as const,
      id: modeId,
      extensionId: "pstdio",
    };
    return [
      { owner: modeOwner, resource: host.getPrimaryResource(), projectId: state.projectId },
      ...levels.map(({ owner, location }) => ({ owner, resource: location.resource, projectId: state.projectId })),
    ];
  };

  // Header and footer rows accumulate from the mode inward; the innermost owner fills the body.
  const ordered = (slot: NavigationTreeSlot) => (slot === "content" ? queries().reverse() : queries());
  // Saved placement can move rows between slots. Every enclosing row must stay out of the body,
  // including declared header/footer rows users moved there.
  const levelSections = (slot: NavigationTreeSlot, index: number, sections: TreeViewSection[], count: number) => {
    const enclosing = slot === "content" ? index > 0 : index < count - 1;
    return enclosing ? pinnedOnly(sections) : sections;
  };
  const structureOf = (slot: NavigationTreeSlot, levels: ReturnType<typeof queries>) =>
    levels.map(({ owner, resource, projectId }, index) =>
      levelSections(
        slot,
        index,
        host.navigationTrees.getStructure(owner, slot, { resource, projectId }),
        levels.length,
      ),
    );

  return {
    getStateScope: () => {
      const state = host.pages.store.getState();
      return resourceNavigationStateScope({
        ...state,
        location: state.navigationLocation === undefined ? state.location : (state.navigationLocation ?? undefined),
        pages: Object.values(state.pages),
        navigationTrees: host.navigationTrees,
      });
    },
    getReadKey: () =>
      JSON.stringify(queries().map(({ owner, resource }) => host.navigationTrees.getReadKey(owner, { resource }))),

    getGroupScope: () => {
      const levels = queries();
      const root = levels[0];
      const active = levels.at(-1);
      if (root && active) return { root: ownerId(root.owner), active: ownerId(active.owner) };
    },

    getStructure: (slot: NavigationTreeSlot) => mergeSections(structureOf(slot, ordered(slot)).flat()),

    async getSections(
      slot: NavigationTreeSlot,
      signal?: AbortSignal,
      onProgress?: (sections: TreeViewSection[]) => void,
    ) {
      const levels = ordered(slot);
      // Each level shows its declared structure until its own read replaces it.
      const available = structureOf(slot, levels);
      await settleReadBatch(
        levels.map(({ owner, resource, projectId }, index) => async (signal) => {
          const publish = (sections: TreeViewSection[]) => {
            signal.throwIfAborted();
            available[index] = levelSections(slot, index, sections, levels.length);
            onProgress?.(mergeSections(available.flat()));
          };
          publish(
            await host.navigationTrees.getSections(owner, slot, { resource, projectId, signal, onProgress: publish }),
          );
        }),
        signal,
      );
      signal?.throwIfAborted();
      return mergeSections(available.flat());
    },

    getDefaultExpandedSectionIds: () => {
      const all = queries();
      return all.flatMap(({ owner }, index) =>
        (index === all.length - 1
          ? (["header", "content", "footer"] as const)
          : (["header", "footer"] as const)
        ).flatMap((slot) => host.navigationTrees.getDefaultExpandedSectionIds(owner, slot)),
      );
    },
    getDefaultExpandedNodeIds: () => {
      const all = queries();
      return all.flatMap(({ owner }, index) =>
        (index === all.length - 1
          ? (["header", "content", "footer"] as const)
          : (["header", "footer"] as const)
        ).flatMap((slot) => host.navigationTrees.getDefaultExpandedNodeIds(owner, slot)),
      );
    },
  };
};
