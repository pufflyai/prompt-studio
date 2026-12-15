import { useUiScope } from "@pstdio/ui";
import { createWebviewDiagnostics, type ExtensionFrameProps } from "pstdio-extensions/bridge/host";
import { useContext, useState } from "react";
import type { WorkbenchCore } from "../../model";
import { useWebviewKeyboardShortcuts } from "../../shell/keybindings/use-webview-keyboard-shortcuts";
import { useWebviewObservation } from "../../shell/resource-changes/webview-observation";
import { WebviewErrorContext } from "./client-error-context";

type FrameLifecycleInput = Pick<ExtensionFrameProps, "capabilities" | "onKeyboardEvent" | "view" | "visible"> & {
  workbench?: WorkbenchCore;
  resource: ExtensionFrameProps["props"]["resource"];
  observeAfterReady?: boolean;
};

export const useBridgeWebviewFrame = (input: FrameLifecycleInput) => {
  const { workbench, resource, visible, observeAfterReady, view } = input;
  const reportClientError = useContext(WebviewErrorContext);
  const surface = useUiScope();
  const keyboard = useWebviewKeyboardShortcuts(workbench);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
      setError(null);
      if (observeAfterReady) setReady(true);
    },
    onDiagnostics: diagnostics.onDiagnostics,
    onClientError(error) {
      void reportClientError(error, view);
    },
    onError(nextError) {
      void reportClientError(nextError, view);
      diagnostics.onError(nextError);
      setError(nextError.message);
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
    ready,
    reportError: (err: Error) => reportClientError(err, view),
    error,
    frame,
    restart() {
      setError(null);
      setReady(false);
    },
  };
};
