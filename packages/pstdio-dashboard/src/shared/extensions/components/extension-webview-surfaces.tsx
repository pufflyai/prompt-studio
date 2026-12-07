import type { LocalizableString } from "@pstdio/sdk/api";
import { useUiScope } from "@pstdio/ui";
import { sizesToContentHeight } from "pstdio-extensions/bridge/contract";
import {
  createWebviewDiagnostics,
  ExtensionFrame,
  type ExtensionFrameProps,
  extensionIframeAllow,
} from "pstdio-extensions/bridge/host";
import { useEffect, useState } from "react";
import { buildApiUrl } from "@/lib/api";
import type { WorkbenchCore } from "../../../workbench/model";
import { useWebviewKeyboardShortcuts } from "../../../workbench/shell/keybindings/use-webview-keyboard-shortcuts";
import { useWebviewObservation } from "../../../workbench/shell/resource-changes/webview-observation";
import { subscribeWebviewExtensionEvents } from "../extension-webview-events";
import { WebviewLoading, type WebviewLoadingKind } from "./webview-loading";

export type WebviewDescriptor = {
  entry: { kind: "package-asset"; path: string; baseUrl: string };
  title?: LocalizableString;
  sandbox?: "default" | "strict";
  assetUrl?: string;
  runtimeUrl?: string;
  moduleUrl?: string;
  styles?: string[];
  capabilities?: string[];
};

const webviewSurfaceBackground = "var(--chakra-colors-vscode-editor-background, var(--chakra-colors-bg))";

const WebviewLoadError = (props: { detail?: string }) => {
  const { detail } = props;

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        paddingInline: "var(--pstdio-space-xl)",
        zIndex: 1,
        display: "grid",
        placeItems: "center",
        background: "color-mix(in srgb, var(--ui-background) 80%, transparent)",
      }}
    >
      <div
        className="dashboard-stack"
        style={{ gap: "var(--pstdio-space-md)", maxWidth: "28rem", textAlign: "center" }}
      >
        <p className="dashboard-text-small" style={{ fontWeight: 500, color: "var(--pstdio-fg-error)" }}>
          Extension view failed to load.
        </p>
        {detail ? (
          <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
            {detail}
          </p>
        ) : null}
      </div>
    </div>
  );
};

export const StaticWebviewSurface = (props: {
  colorScheme: "dark" | "light";
  title: string;
  webview: WebviewDescriptor;
}) => {
  const { colorScheme, title, webview } = props;
  const [state, setState] = useState<"loading" | "loaded" | "error">("loading");
  const src = webview.assetUrl
    ? buildApiUrl(webview.assetUrl)
    : new URL(webview.entry.path, webview.entry.baseUrl).toString();
  const sandbox = webview.sandbox === "strict" ? "allow-scripts" : "allow-scripts allow-forms allow-popups";

  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        minHeight: 0,
        backgroundColor: webviewSurfaceBackground,
      }}
    >
      {state === "loading" ? <WebviewLoading kind="page" background={webviewSurfaceBackground} /> : null}
      {state === "error" ? <WebviewLoadError /> : null}
      <iframe
        title={title}
        allow={extensionIframeAllow(webview.capabilities)}
        src={src}
        sandbox={sandbox}
        width="100%"
        height="100%"
        style={{ border: 0, colorScheme }}
        onLoad={() => setState("loaded")}
        onError={() => setState("error")}
      />
    </div>
  );
};

interface BridgedWebviewSurfaceProps {
  visible?: boolean;
  workbench?: WorkbenchCore;
  sizing?: ExtensionFrameProps["sizing"];
  loading: WebviewLoadingKind;
  capabilities: ExtensionFrameProps["capabilities"];
  extensionProps: ExtensionFrameProps["props"];
  hostEvents: NonNullable<ExtensionFrameProps["hostEvents"]>;
  theme: "dark" | "light";
  view: ExtensionFrameProps["view"];
}

export const BridgedWebviewSurface = (props: BridgedWebviewSurfaceProps) => {
  const { capabilities, extensionProps, hostEvents, theme, view } = props;
  const [ready, setReady] = useState(false);
  const surface = useUiScope();
  const keyboard = useWebviewKeyboardShortcuts(props.workbench);
  const [error, setError] = useState<string | null>(null);
  const { projectId } = extensionProps;
  useEffect(() => subscribeWebviewExtensionEvents(hostEvents, projectId), [hostEvents, projectId]);
  const observed = useWebviewObservation(
    props.workbench,
    extensionProps.resource,
    capabilities,
    props.visible !== false && ready && !error,
  );
  const diagnostics = createWebviewDiagnostics(view);

  return (
    <div
      style={{
        position: "relative",
        width: props.sizing === "content-width" ? "max-content" : "100%",
        height: sizesToContentHeight(props.sizing) ? "auto" : "100%",
        minHeight: 0,
        backgroundColor: webviewSurfaceBackground,
        display: "flex",
        flexDirection: "column",
      }}
    >
      {error ? <WebviewLoadError detail={error} /> : null}
      {!error && !ready ? <WebviewLoading kind={props.loading} background={webviewSurfaceBackground} /> : null}
      <ExtensionFrame
        visible={props.visible}
        {...keyboard}
        themeRoot={() => surface?.root.current ?? null}
        onKeyboardEvent={(event) => {
          if (props.workbench && !props.workbench.activation.isActive()) return;
          document.dispatchEvent(new KeyboardEvent("keydown", { ...event, bubbles: true, cancelable: true }));
        }}
        sizing={props.sizing}
        view={view}
        props={extensionProps}
        theme={theme}
        capabilities={observed}
        hostEvents={hostEvents}
        title={view.label}
        onRestart={() => {
          setError(null);
          setReady(false);
        }}
        onReady={() => {
          diagnostics.onReady();
          setError(null);
          setReady(true);
        }}
        onDiagnostics={diagnostics.onDiagnostics}
        onError={(err) => {
          diagnostics.onError(err);
          setError(err.message);
        }}
      />
    </div>
  );
};
