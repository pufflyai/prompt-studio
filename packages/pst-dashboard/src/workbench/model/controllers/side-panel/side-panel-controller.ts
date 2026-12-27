import type { LayoutModel } from "../../registries/layout/layout-model";
import type { WorkbenchSidePanelMode } from "../../registries/layout/layout-types";
import { createDisposable, type Disposable } from "../../shared/disposable";

export type { WorkbenchSidePanelMode };

export type WorkbenchSidePanelChangeListener = (mode: WorkbenchSidePanelMode) => void;

export interface WorkbenchSidePanelController {
  canFloat(): boolean;
  getMode(): WorkbenchSidePanelMode;
  setMode(mode: WorkbenchSidePanelMode): void;
  /** Opens a closed panel. In a mode with its own presentation, the panel returns docked or floating as the user left it. */
  open(): void;
  /** How often someone closed the panel. A panel that closes because its last content went away does not count. */
  getCloseCount(): number;
  onDidChange(listener: WorkbenchSidePanelChangeListener): Disposable;
}

export interface CreateWorkbenchSidePanelControllerInput {
  layout: Pick<LayoutModel, "getLayout" | "setSidePanelMode" | "store">;
  validateMode?(mode: WorkbenchSidePanelMode): void;
  getFloatingPanels?(): "visible" | "hidden";
  getPresentation?(): "attached" | "floating" | undefined;
  onDidChangePolicy?(listener: () => void): Disposable;
  initialMode?: WorkbenchSidePanelMode;
}

// The layout's side region owns the mode, so it follows layout persistence scopes
// like every other region. The controller only applies the floating policy.
export const createWorkbenchSidePanelController = (input: CreateWorkbenchSidePanelControllerInput) => {
  const canFloat = () => input.getFloatingPanels?.() !== "hidden";
  const resolveMode = (mode: WorkbenchSidePanelMode) => (!canFloat() && mode === "floating" ? "attached" : mode);
  const defaultPresentation = input.initialMode === "attached" ? "attached" : "floating";
  const getMode = () => {
    const side = input.layout.getLayout().regions.side;
    return side.visible ? resolveMode(side.presentation ?? input.getPresentation?.() ?? defaultPresentation) : "closed";
  };

  let closeCount = 0;
  const setMode = (mode: WorkbenchSidePanelMode) => {
    input.validateMode?.(mode);
    if (mode === "closed") closeCount += 1;
    input.layout.setSidePanelMode(resolveMode(mode));
  };

  return {
    canFloat,
    getMode,
    setMode,
    getCloseCount: () => closeCount,
    open: () => {
      if (getMode() !== "closed") return;
      const preferred = input.getPresentation?.();
      const last = preferred && input.layout.getLayout().regions.side.presentation;
      setMode(resolveMode(last ?? preferred ?? "attached"));
    },
    onDidChange(listener: WorkbenchSidePanelChangeListener) {
      let current = getMode();
      const notify = () => {
        const next = getMode();
        if (next === current) return;
        current = next;
        listener(next);
      };
      const unsubscribe = input.layout.store.subscribe(notify);
      const policy = input.onDidChangePolicy?.(notify);
      return createDisposable(() => {
        unsubscribe();
        policy?.dispose();
      });
    },
  };
};
