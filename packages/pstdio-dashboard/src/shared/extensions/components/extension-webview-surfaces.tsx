import { Box, Center, Stack, Text } from "@chakra-ui/react";
import type { LocalizableString } from "@pstdio/sdk/api";
import { useUiScope } from "@pstdio/ui";
import type { WorkbenchCore } from "@pstdio/workbench";
import { useWebviewKeyboardShortcuts, useWebviewObservation } from "@pstdio/workbench/react";
import { sizesToContentHeight } from "pstdio-extensions/bridge/contract";
import {
  createWebviewDiagnostics,
  ExtensionFrame,
  type ExtensionFrameProps,
  extensionIframeAllow,
} from "pstdio-extensions/bridge/host";
import { useEffect, useState } from "react";
import { buildApiUrl } from "@/lib/api";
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
    <Center position="absolute" inset="0" px="md" zIndex={1} bg="bg/80">
      <Stack gap="xs" maxW="md" textAlign="center">
        <Text textStyle="paragraph/S/medium" color="fg.error">
          Extension view failed to load.
        </Text>
        {detail ? (
          <Text textStyle="paragraph/XS/regular" color="fg.muted">
            {detail}
          </Text>
        ) : null}
      </Stack>
    </Center>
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
    <Box position="relative" width="100%" height="100%" minH="0" bg={webviewSurfaceBackground}>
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
    </Box>
  );
};

interface BridgedWebviewSurfaceProps {
  visible?: boolean;
  deferLoad: boolean;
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
  const [ready, setReady] = useState(false);
  // A retained page can lose its viewer authority before the guest makes its first read.
  if (props.deferLoad && !ready) return null;
  return <MountedBridgedWebviewSurface {...props} ready={ready} onReadyChange={setReady} />;
};

const MountedBridgedWebviewSurface = (
  props: BridgedWebviewSurfaceProps & { ready: boolean; onReadyChange(ready: boolean): void },
) => {
  const { capabilities, extensionProps, hostEvents, onReadyChange, ready, theme, view } = props;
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
    <Box
      position="relative"
      width={props.sizing === "content-width" ? "max-content" : "full"}
      height={sizesToContentHeight(props.sizing) ? "auto" : "full"}
      minH="0"
      bg={webviewSurfaceBackground}
      display="flex"
      flexDirection="column"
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
          onReadyChange(false);
        }}
        onReady={() => {
          diagnostics.onReady();
          setError(null);
          onReadyChange(true);
        }}
        onDiagnostics={diagnostics.onDiagnostics}
        onError={(err) => {
          diagnostics.onError(err);
          setError(err.message);
        }}
      />
    </Box>
  );
};
