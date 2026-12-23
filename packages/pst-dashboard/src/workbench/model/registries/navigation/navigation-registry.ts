import type {
  NavigationTargetDialog,
  NavigationTargetStatus,
  NavigationTargetViewer,
  PlacementIdentity,
  NavigationTargetPage as SdkNavigationTargetPage,
  NavigationTargetPanel as SdkNavigationTargetPanel,
} from "@pstdio/sdk/extensions";
import { isNavigationTarget } from "@pstdio/sdk/extensions";
import {
  type ContributionMetadata,
  normalizeContributionMetadata,
  type RegisteredContributionMetadata,
} from "../../shared/contributions/metadata";
import { createDisposable, type Disposable } from "../../shared/disposable";
import { createWorkbenchStore, type WorkbenchStore } from "../../shared/store/workbench-store";
import { runWorkbenchEffect } from "../../shared/workbench-effect";
import type { WorkbenchPanelRegion } from "../layout/layout-types";

/** Core-only panel ref for host-owned shell placements. Extensions cannot address them. */
export interface ShellPlacementRef {
  kind: "shell-placement";
  id: string;
}

export interface NavigationTargetShellPanel {
  kind: "panel";
  panel: ShellPlacementRef;
  resource?: SdkNavigationTargetPanel["resource"];
  open?: SdkNavigationTargetPanel["open"];
  title?: string;
  region?: WorkbenchPanelRegion;
}

export type NavigationTargetPanel =
  | (SdkNavigationTargetPanel & { region?: WorkbenchPanelRegion })
  | NavigationTargetShellPanel;

export type NavigationTargetPage = SdkNavigationTargetPage;

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export interface NavigationTargetCommand {
  kind: "command";
  commandId: string;
  args?: unknown;
  region?: WorkbenchPanelRegion;
}

export interface NavigationTargetHref {
  kind: "href";
  href: string;
}

export type NavigationTargetItem =
  | NavigationTargetPage
  | NavigationTargetDialog
  | NavigationTargetPanel
  | NavigationTargetViewer
  | NavigationTargetStatus
  | NavigationTargetCommand
  | NavigationTargetHref;

export interface NavigationTargetCompound {
  kind: "compound";
  targets: readonly (NavigationTargetPage | NavigationTargetPanel)[];
}

export type NavigationTarget = NavigationTargetItem | NavigationTargetCompound;

export interface NavigationParser {
  id: string;
  priority?: number;
  canParse(location: string): boolean;
  parse(location: string): NavigationTarget;
}

export type RegisteredNavigationParser = Omit<NavigationParser, "priority"> & RegisteredContributionMetadata;

// Minimal presenter surface the navigation dispatcher needs; resolved through a
// closure to break the otherwise-circular core ↔ navigation dep.
export interface NavigationDispatcherContext {
  canOpenPanel?(target: NavigationTargetPanel): boolean;
  canExecuteCommand?(commandId: string): boolean;
  prepareNavigation?(
    targets: readonly (NavigationTargetPage | NavigationTargetPanel)[],
    context?: NavigationInvocationContext,
  ): { commit(): unknown };
  openPanelTarget?(target: NavigationTargetPanel, context?: NavigationInvocationContext): unknown;
  openPageTarget?(target: NavigationTargetPage, context?: NavigationInvocationContext): unknown;
  openDialogTarget?(target: NavigationTargetDialog): unknown;
  openStatusTarget?(target: NavigationTargetStatus): unknown;
  openViewerTarget?(target: NavigationTargetViewer, context?: NavigationInvocationContext): unknown;
  executeCommand(
    commandId: string,
    args?: unknown,
    region?: WorkbenchPanelRegion,
    context?: NavigationInvocationContext,
  ): Promise<unknown> | unknown;
  openHref?(href: string, context?: NavigationInvocationContext): Promise<unknown> | unknown;
}
export interface MainAddNavigation {
  isCurrent(): boolean;
  trayAction(): "panel-add" | undefined;
  accept(result: unknown): void;
}

export interface NavigationInvocationContext {
  projectId?: string;
  removalVersion?: number;
  /** Host action explicitly targeting a tab tray. */
  trayAction?: "panel-add" | "tab-drop";
  trayRegion?: WorkbenchPanelRegion;
  /** Shared by the host while dispatching all results from one Main Add. */
  mainAdd?: MainAddNavigation;
  /** Host-owned lifetime guard. It is never read from an extension target. */
  isViewerCurrent?(): boolean;
  /** Captured by the host from the calling view, never accepted from extension payloads. */
  viewer?: PlacementIdentity;
  /** Internal presentation handoff, called only after viewer replacement is authorized. */
  onViewerReplace?(resource: NavigationTargetViewer["resource"]): void;
  /** Host-only source cleanup after navigation is accepted and before layouts are saved. */
  onNavigationCommit?(): void;
}

const byPriorityAndId = (left: { id: string; priority: number }, right: { id: string; priority: number }) =>
  right.priority - left.priority || left.id.localeCompare(right.id);

export interface NavigationRegistryStoreState {
  parsers: Record<string, RegisteredNavigationParser>;
}

export interface NavigationRegistry {
  store: WorkbenchStore<NavigationRegistryStoreState>;
  registerParser(parser: NavigationParser, metadata?: ContributionMetadata): Disposable;
  listParsers(): RegisteredNavigationParser[];
  resolveLocation(location: string): NavigationTarget;
  openTarget(target: NavigationTarget, context?: NavigationInvocationContext): Promise<readonly unknown[]>;
  /** Opens a page location through the shared executor. */
  openPage(target: Omit<NavigationTargetPage, "kind">): Promise<readonly unknown[]>;
  /** Opens or activates an owned panel through the shared executor. */
  openPanel(target: DistributiveOmit<NavigationTargetPanel, "kind">): Promise<readonly unknown[]>;
  navigate(location: string): Promise<readonly unknown[]>;
  onDidOpenTarget(listener: (target: NavigationTarget) => void): Disposable;
}

export interface CreateNavigationRegistryInput {
  getProjectId?(): string | undefined;
  // Returns the presenters the dispatcher should call. Lazy so `createWorkbench`
  // can install the navigation registry before the rest of the core is ready.
  resolveDispatcher?(): NavigationDispatcherContext;
}

const invocationCurrent = (
  context: NavigationInvocationContext | undefined,
  getProjectId: CreateNavigationRegistryInput["getProjectId"],
) => {
  if (context?.projectId !== undefined && getProjectId && context.projectId !== getProjectId())
    throw new Error("The calling view belongs to another project");
  return context?.isViewerCurrent?.() !== false;
};

const noDispatcher = (): NavigationDispatcherContext => {
  throw new Error("navigation.openTarget: no dispatcher available (configure resolveDispatcher)");
};

const dispatchItem = async (
  target: NavigationTargetItem,
  dispatcher: NavigationDispatcherContext,
  context?: NavigationInvocationContext,
) => {
  if (target.kind === "dialog") {
    if (!dispatcher.openDialogTarget) throw new Error("Dialog navigation is not configured");
    return dispatcher.openDialogTarget(target);
  }
  if (target.kind === "status") {
    if (!dispatcher.openStatusTarget) throw new Error("Status bar navigation is not configured");
    return dispatcher.openStatusTarget(target);
  }
  if (target.kind === "page") {
    if (!dispatcher.openPageTarget) throw new Error("navigation.openTarget: page target dispatcher is not configured");
    return dispatcher.openPageTarget(target, context);
  }
  if (target.kind === "panel") {
    if (!dispatcher.openPanelTarget)
      throw new Error("navigation.openTarget: panel target dispatcher is not configured");
    return dispatcher.openPanelTarget(target, context);
  }
  if (target.kind === "viewer") {
    if (!dispatcher.openViewerTarget) throw new Error("Viewer navigation is not configured");
    return dispatcher.openViewerTarget(target, context);
  }
  if (target.kind === "href") {
    if (!dispatcher.openHref) throw new Error(`Cannot open navigation href target: ${target.href}`);
    return dispatcher.openHref(target.href, context);
  }
  return dispatcher.executeCommand(target.commandId, target.args, target.region, context);
};

const validateItem = (target: NavigationTargetItem, dispatcher: NavigationDispatcherContext) => {
  if (target.kind === "href" && !isNavigationTarget(target)) {
    throw new Error("Navigation requires an HTTP or HTTPS URL or a Prompt Studio link.");
  }
  if (target.kind === "panel" && dispatcher.canOpenPanel?.(target) === false) {
    throw new Error(`Cannot open navigation panel target: ${target.panel.id}`);
  }
  if (target.kind === "command" && dispatcher.canExecuteCommand?.(target.commandId) === false) {
    throw new Error(`Cannot open navigation command target: ${target.commandId}`);
  }
};

const toItems = (target: NavigationTarget): readonly NavigationTargetItem[] =>
  target.kind === "compound" ? target.targets : [target];

export const createNavigationRegistry = (input: CreateNavigationRegistryInput = {}): NavigationRegistry => {
  const resolveDispatcher = input.resolveDispatcher ?? noDispatcher;
  const listeners = new Set<(target: NavigationTarget) => void>();

  const store = createWorkbenchStore<NavigationRegistryStoreState>({
    name: "workbench.navigation",
    initialState: { parsers: {} },
  });

  const removeKey = <T>(record: Record<string, T>, key: string): Record<string, T> => {
    const { [key]: _removed, ...rest } = record;
    return rest;
  };

  const registry: NavigationRegistry = {
    store,

    registerParser(parser, metadata) {
      const snapshot = store.getState();
      if (snapshot.parsers[parser.id]) throw new Error(`Navigation parser already registered: ${parser.id}`);

      const { priority, ...parserContribution } = parser;
      const record: RegisteredNavigationParser = {
        ...parserContribution,
        ...normalizeContributionMetadata({ ...metadata, priority: metadata?.priority ?? priority }),
      };

      store.setState({ ...snapshot, parsers: { ...snapshot.parsers, [parser.id]: record } }, false, "registerParser");

      return createDisposable(() => {
        const current = store.getState();
        if (current.parsers[parser.id] !== record) return;
        store.setState({ ...current, parsers: removeKey(current.parsers, parser.id) }, false, "unregisterParser");
      });
    },

    listParsers() {
      return Object.values(store.getState().parsers).sort(byPriorityAndId);
    },

    resolveLocation(location) {
      const parser = this.listParsers().find((candidate) => candidate.canParse(location));
      if (!parser) throw new Error(`No navigation parser registered for location: ${location}`);
      return canonicalNavigationTarget(parser.parse(location));
    },

    async openTarget(target, context) {
      target = canonicalNavigationTarget(target);
      if (!invocationCurrent(context, input.getProjectId)) return [];
      const dispatcher = resolveDispatcher();
      const items = toItems(target);
      const results: unknown[] = [];

      for (const item of items) validateItem(item, dispatcher);

      if (target.kind === "compound") {
        if (target.targets.some((item) => item.kind !== "page" && item.kind !== "panel"))
          throw new Error("Compound navigation accepts only page and panel targets");
        if (!dispatcher.prepareNavigation)
          throw new Error("navigation.openTarget: navigation preparation is not configured");
        const prepared = dispatcher.prepareNavigation(target.targets, context);
        const result = [prepared.commit()];
        for (const listener of listeners) runWorkbenchEffect("navigation observer", () => listener(target));
        return result;
      }
      for (const item of items) results.push(await dispatchItem(item, dispatcher, context));
      for (const listener of listeners) runWorkbenchEffect("navigation observer", () => listener(target));
      return results;
    },

    async openPage(target) {
      return registry.openTarget({ ...target, kind: "page" });
    },

    async openPanel(target) {
      return registry.openTarget({ ...target, kind: "panel" } as NavigationTargetPanel);
    },

    async navigate(location) {
      return registry.openTarget(registry.resolveLocation(location));
    },
    onDidOpenTarget(listener) {
      listeners.add(listener);
      return createDisposable(() => listeners.delete(listener));
    },
  };

  return registry;
};

import { canonicalNavigationTarget } from "../../shared/contributions/canonical-navigation";
