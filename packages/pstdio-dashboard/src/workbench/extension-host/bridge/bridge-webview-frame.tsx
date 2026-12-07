import type { WebviewHostProps } from "@pstdio/sdk/extensions";
import { useUiScope } from "@pstdio/ui";
import { sizesToContentHeight } from "pstdio-extensions/bridge/contract";
import { createWebviewDiagnostics, ExtensionFrame, type ExtensionFrameProps } from "pstdio-extensions/bridge/host";
import { useEffect, useState } from "react";
import type { WorkbenchCore } from "../../model";
import { useWebviewKeyboardShortcuts } from "../../shell/keybindings/use-webview-keyboard-shortcuts";
import { useWebviewObservation } from "../../shell/resource-changes/webview-observation";
import { useStatusBarContext } from "./use-status-bar-context";
import { resolveWebviewPageProps } from "./webview-page-props";

type BridgeWebviewFrameProps = Omit<ExtensionFrameProps, "onDiagnostics" | "onError" | "onReady"> & {
  workbench: WorkbenchCore;
  statusBar?: boolean;
};

/** A bridged webview that shows one failure message, in theme colors, when it cannot load. */
export const BridgeWebviewFrame = (props: BridgeWebviewFrameProps) => {
  const { view, workbench, statusBar, ...frameProps } = props;
  const surface = useUiScope();
  const keyboard = useWebviewKeyboardShortcuts(workbench);
  const [pageState, setPageState] = useState(workbench.pages.store.getState);
  useEffect(() => workbench.pages.store.subscribe((state) => setPageState(state)), [workbench]);
  const statusBarContext = useStatusBarContext(statusBar ? workbench : undefined);
  const host = frameProps.props as Partial<WebviewHostProps> | undefined;
  const pageProps = resolveWebviewPageProps(pageState, { ...host?.viewLocation, resource: host?.resource });
  const [error, setError] = useState<string | null>(null);
  const observed = useWebviewObservation(
    workbench,
    host?.resource,
    frameProps.capabilities,
    props.visible !== false && !error,
  );
  const diagnostics = createWebviewDiagnostics(view);

  return (
    <div
      className="dashboard-stack"
      style={{
        position: "relative",
        width: props.sizing === "content-width" ? "max-content" : "100%",
        height: sizesToContentHeight(props.sizing) ? "auto" : "100%",
        minHeight: 0,
      }}
    >
      {error ? (
        <div
          className="dashboard-row"
          style={{
            justifyContent: "center",
            position: "absolute",
            inset: 0,
            paddingInline: "var(--pstdio-space-xl)",
            zIndex: "1",
            backgroundColor: "var(--ui-background)",
          }}
        >
          <div
            className="dashboard-stack"
            style={{ gap: "var(--pstdio-space-md)", maxWidth: "var(--pstdio-space-xl)", textAlign: "center" }}
          >
            <p className="dashboard-text-small" style={{ fontWeight: 500, color: "var(--pstdio-fg-error)" }}>
              Extension view failed to load.
            </p>
            <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
              {error}
            </p>
          </div>
        </div>
      ) : null}
      <ExtensionFrame
        view={view}
        {...frameProps}
        capabilities={observed}
        {...keyboard}
        themeRoot={() => surface?.root.current ?? null}
        onKeyboardEvent={(event) => {
          if (!workbench.activation.isActive()) return;
          if (frameProps.onKeyboardEvent) frameProps.onKeyboardEvent(event);
          else document.dispatchEvent(new KeyboardEvent("keydown", { ...event, bubbles: true, cancelable: true }));
        }}
        props={{ ...frameProps.props, ...pageProps, statusBarContext }}
        onReady={() => {
          diagnostics.onReady();
          setError(null);
        }}
        onDiagnostics={diagnostics.onDiagnostics}
        onError={(nextError) => {
          diagnostics.onError(nextError);
          setError(nextError.message);
        }}
      />
    </div>
  );
};
