import type { QueryChangeEnvelope } from "@pstdio/sdk/extensions";
import type { WebviewSizing } from "pst-extensions/bridge/contract";
import { createDisposable, type Disposable } from "../../shared/disposable";
import { createWorkbenchStore, type WorkbenchStore } from "../../shared/store/workbench-store";
import type { WorkbenchCore } from "../../workbench-core";
import type {
  PlaceholderContribution,
  RegisteredPlaceholderContribution,
  WorkbenchPanelContribution,
  WorkbenchPanelInstance,
} from "../layout/layout-model";
import { rendererRefreshScopes } from "./renderer-refresh-key";

export interface WorkbenchPanelRenderInput {
  /** Supplies the active content context to status widgets and their popovers. */
  statusBar?: boolean;
  workbench: WorkbenchCore;
  /** Actual rendered view; a companion header retains its owning instance identity. */
  viewId?: string;
  panel: WorkbenchPanelContribution | PlaceholderContribution | RegisteredPlaceholderContribution;
  instance: WorkbenchPanelInstance;
  refresh: () => void;
  /** Whether the owning presentation is visible; hidden views retain their state. */
  visible?: boolean;
  /** Whether the placement is still open while its presentation is retained. */
  placementOpen?: boolean;
  /** Selection within the owning region, independent of whether that region is visible. */
  placementSelected?: boolean;
  /** Source selected by the host for a custom text presentation. Never read from guest props. */
  textTarget?: NativeDocumentTarget;
  /** Intrinsic sizing for embedded surfaces such as status details. */
  sizing?: WebviewSizing;
}

/** Bind a data contribution to a React view without installing executable UI in the model. */
export type WorkbenchRendererRegistration =
  | {
      id: string;
      component: "kanban" | "resourceList" | "dataTable" | "controls" | "file" | "tree" | "tabs";
      render?: never;
    }
  | { id: string; component?: never; render: (input: WorkbenchPanelRenderInput) => unknown };

export type WorkbenchRendererChangeListener = () => void;

export interface WorkbenchRendererStoreState {
  renderers: Record<string, WorkbenchRendererRegistration>;
  refreshKeys: Record<string, number>;
}

export interface WorkbenchRendererRegistry {
  store: WorkbenchStore<WorkbenchRendererStoreState>;
  registerRenderer(renderer: WorkbenchRendererRegistration): Disposable;
  getRenderer(id: string): WorkbenchRendererRegistration | undefined;
  listRenderers(): WorkbenchRendererRegistration[];
  refreshRenderer(id: string, event?: QueryChangeEnvelope): void;
  onDidChange(listener: WorkbenchRendererChangeListener): Disposable;
}

export interface CreateWorkbenchRendererRegistryInput {
  initialRenderers?: WorkbenchRendererRegistration[];
}

export const createWorkbenchRendererRegistry = (
  input: CreateWorkbenchRendererRegistryInput = {},
): WorkbenchRendererRegistry => {
  const store = createWorkbenchStore<WorkbenchRendererStoreState>({
    name: "workbench.renderers",
    initialState: { renderers: {}, refreshKeys: {} },
  });

  const registry: WorkbenchRendererRegistry = {
    store,

    registerRenderer(renderer) {
      const snapshot = store.getState();
      if (snapshot.renderers[renderer.id]) throw new Error(`Renderer already registered: ${renderer.id}`);
      store.setState(
        { ...snapshot, renderers: { ...snapshot.renderers, [renderer.id]: renderer } },
        false,
        "registerRenderer",
      );

      return createDisposable(() => {
        const current = store.getState();
        if (current.renderers[renderer.id] !== renderer) return;
        const { [renderer.id]: _removed, ...renderers } = current.renderers;
        const { [renderer.id]: _refreshKey, ...refreshKeys } = current.refreshKeys;
        store.setState({ renderers, refreshKeys }, false, "unregisterRenderer");
      });
    },

    getRenderer: (id) => store.getState().renderers[id],

    listRenderers: () => Object.values(store.getState().renderers),

    refreshRenderer(id, event) {
      const snapshot = store.getState();
      if (!snapshot.renderers[id]) throw new Error(`Renderer is not registered: ${id}`);
      const refreshKeys = { ...snapshot.refreshKeys };
      for (const scope of rendererRefreshScopes(id, event)) refreshKeys[scope] = (refreshKeys[scope] ?? 0) + 1;
      store.setState({ ...snapshot, refreshKeys }, false, "refreshRenderer");
    },

    onDidChange(listener) {
      return createDisposable(
        store.subscribeSelector(
          (state) => state.renderers,
          () => listener(),
        ),
      );
    },
  };

  for (const renderer of input.initialRenderers ?? []) registry.registerRenderer(renderer);
  return registry;
};

import type { NativeDocumentTarget } from "pst-api-contracts";
