import { useUiScope } from "@pstdio/ui";
import {
  parseWebviewCapabilityDeclaration,
  redactFramePaths,
  WEBVIEW_HOST_CAPABILITY_VERSION,
} from "pst-extensions/bridge/contract";
import { createWebviewDiagnostics, type ExtensionFrameProps } from "pst-extensions/bridge/host";
import { useContext, useState } from "react";
import { ClientErrorContext } from "../../client-error-context";
import type { WorkbenchCore } from "../../model";
import { viewerBindingKey } from "../../model/controllers/resource-viewers/viewer-captures";
import { useWebviewKeyboardShortcuts } from "../../shell/keybindings/use-webview-keyboard-shortcuts";
import { useWebviewObservation } from "../../shell/resource-changes/webview-observation";

type FrameLifecycleInput = Pick<ExtensionFrameProps, "capabilities" | "onKeyboardEvent" | "view" | "visible"> & {
  workbench?: WorkbenchCore;
  resource: ExtensionFrameProps["props"]["resource"];
  observeAfterReady?: boolean;
};

const declaresUnsavedChanges = (declaration: string) => {
  const { name, scope, version } = parseWebviewCapabilityDeclaration(declaration);
  return name === "placement.setUnsavedChanges" && scope === undefined && version === WEBVIEW_HOST_CAPABILITY_VERSION;
};

const initialLifecycle = (editorKey: string | undefined) => ({
  owner: { editorKey },
  ready: false,
  error: null as string | null,
});

export const useBridgeWebviewFrame = (input: FrameLifecycleInput) => {
  const { workbench, resource, visible, observeAfterReady, view } = input;
  const reportClientError = useContext(ClientErrorContext);
  const surface = useUiScope();
  const keyboard = useWebviewKeyboardShortcuts(workbench);
  // An old async save must never call through the new document's host.
  // Only editors opting into this contract get a document-scoped guest.
  const editorKey =
    workbench && view.webview.capabilities?.some(declaresUnsavedChanges)
      ? JSON.stringify([workbench.pages.store.getState().projectId, viewerBindingKey(workbench, resource)])
      : undefined;
  const [lifecycle, setLifecycle] = useState(() => initialLifecycle(editorKey));
  // Reset before the replacement renders. Even reopening A after B has a new owner.
  if (lifecycle.owner.editorKey !== editorKey) setLifecycle(initialLifecycle(editorKey));
  const { ready, error, owner } = lifecycle;
  const update = (ready: boolean, error: string | null) =>
    setLifecycle((current) => (current.owner === owner ? { owner, ready, error } : current));
  const capabilities = useWebviewObservation(
    workbench,
    resource,
    input.capabilities,
    visible !== false && !error && (!observeAfterReady || ready),
  );
  const diagnostics = createWebviewDiagnostics(view);

  const frame = {
    ...keyboard,
    capabilities,
    themeRoot: () => surface?.root.current ?? null,
    onKeyboardEvent(event) {
      if (workbench && !workbench.activation.isActive()) return;
      if (input.onKeyboardEvent) input.onKeyboardEvent(event);
      else document.dispatchEvent(new KeyboardEvent("keydown", { ...event, bubbles: true, cancelable: true }));
    },
    onReady() {
      diagnostics.onReady();
      update(!!observeAfterReady, null);
    },
    onDiagnostics: diagnostics.onDiagnostics,
    onClientError(error) {
      void reportClientError(error, view);
    },
    onError(nextError) {
      void reportClientError(nextError, view);
      diagnostics.onError(nextError);
      update(false, redactFramePaths(nextError.message));
    },
  } satisfies Pick<
    ExtensionFrameProps,
    | "keyboardShortcuts"
    | "onShortcut"
    | "capabilities"
    | "themeRoot"
    | "onKeyboardEvent"
    | "onReady"
    | "onDiagnostics"
    | "onClientError"
    | "onError"
  >;

  return {
    editorKey,
    ready,
    reportError: (err: Error) => reportClientError(err, view),
    error,
    frame,
    restart() {
      update(false, null);
    },
  };
};
