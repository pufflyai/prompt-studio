import type { CommandParamSchema, WorkbenchCommandExecutionContext } from "../../registries/commands/command-registry";
import type { RegisteredMenuItem } from "../../registries/menus/menu-registry";
import type { ResourceBrowseEntry } from "../../registries/resources/resource-registry";
import { createDisposable, type Disposable } from "../../shared/disposable";
import { createWorkbenchStore, type WorkbenchStore } from "../../shared/store/workbench-store";

export type WorkbenchCommandPaletteChangeListener = (open: boolean) => void;
export type WorkbenchCommandPaletteView = "main" | "theme";

// A pending request to collect a command's params before running it. Held on the
// controller (not in a single React tree) so any surface — palette entries, header
// actions, tree actions — can open the one shared params dialog.
export interface WorkbenchCommandParamsRequest {
  record: {
    command: {
      id: string;
      label: string;
      params?: CommandParamSchema;
      resourceMutation?: import("@pstdio/sdk/extensions").CommandDefinition["resourceMutation"];
    };
  };
  label: string;
  /** The confirm button. Without it the dialog says "Run", or "Save" for a rename. */
  submitLabel?: string;
  action?: RegisteredMenuItem;
  args?: unknown;
  context?: WorkbenchCommandExecutionContext;
}

export interface WorkbenchCommandConfirmation {
  label: string;
  description?: string;
  buttonLabel?: string;
  onConfirm?: () => Promise<void>;
  resolve(confirmed: boolean): void;
}

export interface WorkbenchResourceSearchRequest {
  label: string;
  placeholder: string;
  list(query: string): readonly ResourceBrowseEntry[];
  subscribe?(listener: () => void): () => void;
}

export interface WorkbenchCommandPaletteState {
  /** Identifies one palette presentation, independently of command params and confirmations. */
  requestId: number;
  resourceSearch: WorkbenchResourceSearchRequest | null;
  confirmation: WorkbenchCommandConfirmation | null;
  open: boolean;
  view: WorkbenchCommandPaletteView;
  initialQuery: string;
  paramsRequest: WorkbenchCommandParamsRequest | null;
}

export interface WorkbenchCommandPaletteOpenInput {
  resourceSearch?: WorkbenchResourceSearchRequest;
  view?: WorkbenchCommandPaletteView;
  initialQuery?: string;
}

export interface WorkbenchCommandPaletteController {
  store: WorkbenchStore<WorkbenchCommandPaletteState>;
  isOpen(): boolean;
  getView(): WorkbenchCommandPaletteView;
  getInitialQuery(): string;
  getParamsRequest(): WorkbenchCommandParamsRequest | null;
  open(input?: WorkbenchCommandPaletteOpenInput): void;
  close(): void;
  /** Captures a close callback that cannot dismiss a later palette presentation. */
  captureClose(onClose: () => void): () => void;
  toggle(): void;
  requestConfirmation(
    label: string,
    options?: Pick<WorkbenchCommandConfirmation, "description" | "buttonLabel" | "onConfirm"> & {
      signal?: AbortSignal;
    },
  ): Promise<boolean>;
  requestParams(request: WorkbenchCommandParamsRequest): void;
  clearParams(): void;
  onDidChange(listener: WorkbenchCommandPaletteChangeListener): Disposable;
}

export interface CreateWorkbenchCommandPaletteControllerInput {
  initialOpen?: boolean;
}

export const createWorkbenchCommandPaletteController = (
  input: CreateWorkbenchCommandPaletteControllerInput = {},
): WorkbenchCommandPaletteController => {
  const internal = createWorkbenchStore<WorkbenchCommandPaletteState>({
    name: "workbench.commandPalette",
    initialState: {
      requestId: 0,
      resourceSearch: null,
      open: input.initialOpen ?? false,
      view: "main",
      initialQuery: "",
      paramsRequest: null,
      confirmation: null,
    },
  });

  // Even identical opens start a new presentation. Params and confirmations have
  // separate lifecycles and must not replace ownership of the palette.
  const setOpenState = (
    next: Pick<WorkbenchCommandPaletteState, "open" | "view" | "initialQuery" | "resourceSearch">,
  ) => {
    const current = internal.getState();
    internal.setState({ ...current, ...next, requestId: current.requestId + 1 }, false, "setCommandPaletteState");
  };

  return {
    store: internal,
    isOpen() {
      return internal.getState().open;
    },
    getView() {
      return internal.getState().view;
    },
    getInitialQuery() {
      return internal.getState().initialQuery;
    },
    getParamsRequest() {
      return internal.getState().paramsRequest;
    },
    open(openInput = {}) {
      setOpenState({
        open: true,
        view: openInput.view ?? "main",
        initialQuery: openInput.initialQuery ?? "",
        resourceSearch: openInput.resourceSearch ?? null,
      });
    },
    close() {
      setOpenState({ open: false, view: "main", initialQuery: "", resourceSearch: null });
    },
    captureClose(onClose) {
      const { requestId } = internal.getState();
      return () => {
        if (internal.getState().requestId === requestId) onClose();
      };
    },
    toggle() {
      setOpenState({ open: !internal.getState().open, view: "main", initialQuery: "", resourceSearch: null });
    },
    requestConfirmation(label, options) {
      const { signal, onConfirm, ...presentation } = options ?? {};
      if (signal?.aborted) return Promise.resolve(false);
      internal.getState().confirmation?.resolve(false);
      return new Promise<boolean>((resolve) => {
        const abort = () => confirmation.resolve(false);
        const confirmation = {
          label,
          ...presentation,
          ...(onConfirm
            ? {
                onConfirm: async () => {
                  if (internal.getState().confirmation !== confirmation || signal?.aborted) return;
                  await onConfirm();
                },
              }
            : {}),
          resolve: (confirmed: boolean) => {
            signal?.removeEventListener("abort", abort);
            if (internal.getState().confirmation === confirmation)
              internal.setState({ ...internal.getState(), confirmation: null });
            resolve(confirmed && !signal?.aborted);
          },
        };
        signal?.addEventListener("abort", abort, { once: true });
        internal.setState({ ...internal.getState(), confirmation });
      });
    },
    requestParams(request) {
      internal.setState({ ...internal.getState(), paramsRequest: request }, false, "requestCommandParams");
    },
    clearParams() {
      if (!internal.getState().paramsRequest) return;
      internal.setState(
        { ...internal.getState(), paramsRequest: null, confirmation: null },
        false,
        "clearCommandParams",
      );
    },
    onDidChange(listener) {
      const unsubscribe = internal.subscribeSelector(
        (state) => state.open,
        (value) => listener(value),
      );
      return createDisposable(unsubscribe);
    },
  };
};
