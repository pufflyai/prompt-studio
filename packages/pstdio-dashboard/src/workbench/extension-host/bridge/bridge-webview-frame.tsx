import { Box, Center, Stack, Text } from "@chakra-ui/react";
import type { WebviewHostProps } from "@pstdio/sdk/extensions";
import { ErrorBoundary } from "@pstdio/ui";
import { sizesToContentHeight } from "pstdio-extensions/bridge/contract";
import { ExtensionFrame, type ExtensionFrameProps } from "pstdio-extensions/bridge/host";
import { useEffect, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import { useBridgeWebviewFrame } from "./use-bridge-webview-frame";
import { useStatusBarContext } from "./use-status-bar-context";
import { resolveWebviewPageProps } from "./webview-page-props";

type BridgeWebviewFrameProps = Omit<ExtensionFrameProps, "onDiagnostics" | "onError" | "onReady"> & {
  workbench: WorkbenchCore;
  statusBar?: boolean;
};

/** A bridged webview that shows one failure message, in theme colors, when it cannot load. */
export const BridgeWebviewFrame = (props: BridgeWebviewFrameProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { view, workbench, statusBar, ...frameProps } = props;
  const [pageState, setPageState] = useState(workbench.pages.store.getState);
  useEffect(() => workbench.pages.store.subscribe((state) => setPageState(state)), [workbench]);
  const statusBarContext = useStatusBarContext(statusBar ? workbench : undefined);
  const host = frameProps.props as Partial<WebviewHostProps> | undefined;
  const pageProps = resolveWebviewPageProps(pageState, { ...host?.viewLocation, resource: host?.resource });
  const { error, frame } = useBridgeWebviewFrame({
    workbench,
    resource: host?.resource,
    capabilities: frameProps.capabilities,
    onKeyboardEvent: frameProps.onKeyboardEvent,
    visible: frameProps.visible,
    view,
  });

  return (
    <Box
      position="relative"
      width={props.sizing === "content-width" ? "max-content" : "full"}
      height={sizesToContentHeight(props.sizing) ? "auto" : "full"}
      minH="0"
      display="flex"
      flexDirection="column"
    >
      {error ? (
        <Center position="absolute" inset="0" px="md" zIndex={1} bg="bg">
          <Stack gap="xs" maxW="md" textAlign="center">
            <Text textStyle="paragraph/S/medium" color="fg.error">
              {translate("extensionViewLoadFailed")}
            </Text>
            <Text textStyle="paragraph/XS/regular" color="fg.muted">
              {error}
            </Text>
          </Stack>
        </Center>
      ) : null}
      <ErrorBoundary
        key={view.id}
        onError={(err) => frame.onClientError({ message: err.message, stack: err.stack, causes: [] })}
      >
        <ExtensionFrame
          view={view}
          {...frameProps}
          {...frame}
          props={{ ...frameProps.props, ...pageProps, statusBarContext }}
        />
      </ErrorBoundary>
    </Box>
  );
};
