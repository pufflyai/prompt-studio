import "@pstdio/ui/style.css";
import { Box, Text } from "@chakra-ui/react";
import {
  defineExtensionView,
  type ExtensionViewRenderContext,
  type GuestHost,
  type PropsStore,
} from "@pstdio/sdk/extensions";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { type ComponentType, useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { EditingError } from "./editing-error";
import { createExampleHost, type ExampleProps, type ExampleViewInput, ViewContext } from "./view-context";

export const viewBackgrounds = {
  sidenav: "var(--chakra-colors-vscode-sideBar-background, var(--chakra-colors-bg-panel))",
  activity: "var(--chakra-colors-vscode-activityBar-background, var(--chakra-colors-bg-muted))",
  panel: "var(--chakra-colors-vscode-panel-background, var(--chakra-colors-bg-panel))",
  status: "transparent",
  widget: "var(--chakra-colors-vscode-editorWidget-background, var(--chakra-colors-bg-panel))",
};

interface ExampleStoreConnection {
  retry?(): Promise<void>;
  connect(
    host: GuestHost,
    props: PropsStore<ExampleProps>,
    onError: (error: unknown) => void,
    onReady?: (ready?: boolean) => void,
  ): () => void;
}
interface ExampleRootProps {
  t: ExtensionViewRenderContext<ExampleProps>["t"];
  Component: ComponentType<{ input: ExampleViewInput }>;
  bridge: GuestHost;
  propsStore: PropsStore<ExampleProps>;
  store?: ExampleStoreConnection;
  background?: string;
}
const ExampleRoot = (props: ExampleRootProps) => {
  const { Component, bridge, propsStore, store, background, t } = props;
  const [host] = useState(() => createExampleHost(bridge));
  const [error, setError] = useState<string>();
  const [ready, setReady] = useState(!store);
  const hostProps = useSyncExternalStore(propsStore.subscribe, propsStore.get, propsStore.get);
  useEffect(
    () =>
      store?.connect(
        bridge,
        propsStore,
        (error) => setError(String(error)),
        (ready = true) => {
          setReady(ready);
          if (ready) setError(undefined);
        },
      ),
    [bridge, propsStore, store],
  );
  const input = {
    host,
    projectId: hostProps.projectId,
    resource: hostProps.resource ?? hostProps.pageLocation?.resource,
    t,
  };
  return (
    <ViewContext value={input}>
      <Box h="100dvh" w="full" display="flex" flexDirection="column" overflow="hidden" color="fg" bg={background}>
        {error && store?.retry ? <EditingError error={error} retry={() => store.retry!()} /> : null}
        {error && !store?.retry ? (
          <Text role="alert" color="fg.error" p="sm">
            {error}
          </Text>
        ) : null}
        <div style={{ flex: "1", minHeight: 0, minWidth: 0 }}>{ready ? <Component input={input} /> : null}</div>
      </Box>
    </ViewContext>
  );
};
export const createExampleView = (
  Component: ExampleRootProps["Component"],
  store?: ExampleStoreConnection,
  background?: string,
) =>
  defineExtensionView<ExampleProps>({
    render({ mount, host, propsStore, t }) {
      const root = createRoot(mount);
      root.render(
        <ChakraProvider value={psTheme}>
          <ExampleRoot
            t={t}
            Component={Component}
            bridge={host}
            propsStore={propsStore}
            store={store}
            background={background}
          />
        </ChakraProvider>,
      );
      return () => root.unmount();
    },
  });
