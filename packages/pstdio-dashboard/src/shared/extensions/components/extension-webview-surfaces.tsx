import { Box, Center, Stack, Text } from "@chakra-ui/react";
import type { LocalizableString } from "@pstdio/sdk/api";
import { ErrorBoundary } from "@pstdio/ui";
import { sizesToContentHeight } from "pstdio-extensions/bridge/contract";
import { ExtensionFrame, type ExtensionFrameProps, extensionIframeAllow } from "pstdio-extensions/bridge/host";
import { type Ref, useEffect, useState } from "react";
import { buildApiUrl } from "@/lib/api";
import { reportClientError } from "@/lib/client-errors";
import { useBridgeWebviewFrame } from "@/workbench/public/extensions";
import type { WorkbenchCore } from "@/workbench/public/index";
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
  surfaceRef?: Ref<HTMLDivElement>;
  visible?: boolean;
  workbench?: WorkbenchCore;
  sizing?: ExtensionFrameProps["sizing"];
  statusWidget?: boolean;
  loading: WebviewLoadingKind;
  capabilities: ExtensionFrameProps["capabilities"];
  extensionProps: ExtensionFrameProps["props"];
  hostEvents: NonNullable<ExtensionFrameProps["hostEvents"]>;
  theme: "dark" | "light";
  view: ExtensionFrameProps["view"];
}

export const BridgedWebviewSurface = (props: BridgedWebviewSurfaceProps) => {
  const { capabilities, extensionProps, hostEvents, theme, view } = props;
  const { projectId } = extensionProps;
  const background = props.statusWidget
    ? "var(--status-widget-fill, var(--chakra-colors-bg))"
    : webviewSurfaceBackground;
  useEffect(() => subscribeWebviewExtensionEvents(hostEvents, projectId), [hostEvents, projectId]);
  const { ready, error, editorKey, frame, restart } = useBridgeWebviewFrame({
    workbench: props.workbench,
    resource: extensionProps.resource,
    capabilities,
    visible: props.visible,
    view,
    observeAfterReady: true,
  });

  return (
    <Box
      ref={props.surfaceRef}
      position="relative"
      width={props.sizing === "content-width" ? "max-content" : "full"}
      height={sizesToContentHeight(props.sizing) ? "auto" : "full"}
      minH="0"
      bg={background}
      display="flex"
      flexDirection="column"
    >
      {error ? <WebviewLoadError detail={error} /> : null}
      <ErrorBoundary key={view.id} onError={(err) => void reportClientError(err, view)}>
        {!error && !ready ? <WebviewLoading kind={props.loading} background={background} /> : null}
        <ExtensionFrame
          key={editorKey}
          visible={props.visible}
          {...frame}
          sizing={props.sizing}
          view={view}
          props={extensionProps}
          theme={theme}
          hostEvents={hostEvents}
          title={view.label}
          onRestart={restart}
        />
      </ErrorBoundary>
    </Box>
  );
};
