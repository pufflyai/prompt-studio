import type { ScopedQueryClient } from "@pstdio/sdk/extensions";
import { queryChangeEnvelopeSchema } from "pst-api-contracts/extension-kernel";
import { canonicalRegistryId } from "../../shared/contributions/identity-aliases";
import {
  type ContributionMetadata,
  normalizeContributionMetadata,
  type RegisteredContributionMetadata,
} from "../../shared/contributions/metadata";
import { createDisposable, type Disposable } from "../../shared/disposable";
import { createWorkbenchStore, type WorkbenchStore } from "../../shared/store/workbench-store";
import type { ControlsRendererContribution } from "../renderers/controls-renderer-registry";
import type { DataTableRendererContribution } from "../renderers/data-table-renderer-registry";
import type { FileRendererContribution } from "../renderers/file-renderer-registry";
import type { KanbanRendererContribution } from "../renderers/kanban-renderer-registry";
import type { WorkbenchRendererRegistration } from "../renderers/renderer-registry";
import type { TreeRendererContribution } from "../renderers/tree-renderer-registry";
import { createRendererReadRegistry, type RendererReadRegistry } from "./renderer-read-registry";

export const workbenchViewIdContextKey = "workbench.view.id";

type NativeViewBody<Kind extends string, Contribution> = { kind: Kind } & Omit<Contribution, "id" | "title" | "icon">;

export interface WorkbenchReactViewBody {
  kind: "react";
  actionBarOrientation?: "horizontal" | "vertical";
  /** Fill the available settings body; full-width also expands its header. Views own scrolling. */
  layout?: "fill" | "full-width";
  render: NonNullable<WorkbenchRendererRegistration["render"]>;
}

export interface WorkbenchWebviewBody extends Omit<WorkbenchReactViewBody, "kind"> {
  kind: "webview";
}

/** The host supplies the shared terminal renderer; extensions declare serializable native views. */
export interface WorkbenchTerminalViewBody extends Omit<WorkbenchReactViewBody, "kind"> {
  kind: "terminal";
}

/** Fixed sections, each with a view of its own. */
export interface WorkbenchTabsViewBody {
  kind: "tabs";
  tabs: readonly { id: string; title: string; icon?: string; viewId: string }[];
  default?: string;
}

export type WorkbenchViewBody =
  | WorkbenchTabsViewBody
  | WorkbenchReactViewBody
  | WorkbenchWebviewBody
  | WorkbenchTerminalViewBody
  | NativeViewBody<"tree", TreeRendererContribution>
  | NativeViewBody<"file", FileRendererContribution>
  | NativeViewBody<"controls", ControlsRendererContribution>
  | NativeViewBody<"kanban", KanbanRendererContribution>
  | NativeViewBody<"resourceList", Omit<KanbanRendererContribution, "onMove" | "onReorder">>
  | NativeViewBody<"dataTable", DataTableRendererContribution>;

export interface WorkbenchViewContribution {
  id: string;
  title: string;
  icon?: string;
  header?: { viewId: string };
  content?: {
    live?: import("../layout/layout-types").WorkbenchPanelTab;
    extensionId: string;
    children: NonNullable<import("@pstdio/sdk/api").WorkbenchExtensionMetadata["views"][number]["content"]>;
  };
  presentation?: import("@pstdio/sdk/extensions").ViewPresentation;
  body: WorkbenchViewBody;
}

export type RegisteredWorkbenchView = WorkbenchViewContribution & RegisteredContributionMetadata;

export interface WorkbenchViewRegistryStoreState {
  views: Record<string, RegisteredWorkbenchView>;
}

export interface WorkbenchViewRegistry {
  reads: RendererReadRegistry;
  store: WorkbenchStore<WorkbenchViewRegistryStoreState>;
  registerView(view: WorkbenchViewContribution, metadata?: ContributionMetadata): Disposable;
  getView(viewId: string): RegisteredWorkbenchView | undefined;
  listViews(): RegisteredWorkbenchView[];
  refreshView(viewId: string, input?: unknown): void;
}

export interface CreateWorkbenchViewRegistryInput {
  queries?: ScopedQueryClient;
  subscribeRefresh?(invalidate: RendererReadRegistry["invalidate"]): () => void;
  registerBody(
    view: WorkbenchViewContribution,
    metadata?: ContributionMetadata,
  ): Disposable & { refresh?(input?: unknown): void };
}

const byPriorityAndId = (left: RegisteredWorkbenchView, right: RegisteredWorkbenchView) =>
  right.priority - left.priority || left.id.localeCompare(right.id);

export const createViewRegistry = (input: CreateWorkbenchViewRegistryInput): WorkbenchViewRegistry => {
  const store = createWorkbenchStore<WorkbenchViewRegistryStoreState>({
    name: "workbench.views",
    initialState: { views: {} },
  });
  const reads = createRendererReadRegistry({ queries: input.queries, subscribeRefresh: input.subscribeRefresh });
  const bodies = new Map<string, Disposable & { refresh?(input?: unknown): void }>();

  return {
    reads,
    store,

    registerView(view, metadata) {
      const snapshot = store.getState();
      if (snapshot.views[view.id]) throw new Error(`View already registered: ${view.id}`);

      const body = input.registerBody(view, metadata);
      bodies.set(view.id, body);

      const record: RegisteredWorkbenchView = {
        ...view,
        ...normalizeContributionMetadata(metadata),
      };
      store.setState(
        {
          views: { ...snapshot.views, [view.id]: record },
        },
        false,
        "registerView",
      );

      return createDisposable(() => {
        const current = store.getState();
        if (current.views[view.id] !== record) return;
        const { [view.id]: _removed, ...views } = current.views;
        store.setState(
          {
            views,
          },
          false,
          "unregisterView",
        );
        body.dispose();
        bodies.delete(view.id);
      });
    },

    getView(viewId) {
      return store.getState().views[canonicalRegistryId(store, viewId)];
    },

    listViews() {
      return Object.values(store.getState().views).sort(byPriorityAndId);
    },

    refreshView(viewId, refreshInput) {
      viewId = canonicalRegistryId(store, viewId);
      const view = store.getState().views[viewId];
      if (!view) throw new Error(`View is not registered: ${viewId}`);
      // Native renderer registries forward their query invalidation. Host-rendered
      // views have no such registry, so the view owner refreshes their reads here.
      if ("render" in view.body) {
        const envelope = queryChangeEnvelopeSchema.safeParse(refreshInput);
        reads.invalidate(viewId, envelope.success ? envelope.data : undefined);
      }
      bodies.get(viewId)?.refresh?.(refreshInput);
    },
  };
};
