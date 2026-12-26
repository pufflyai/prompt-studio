import "@pstdio/ui/style.css";
import { Box, Text } from "@chakra-ui/react";
import type { GuestHost } from "@pstdio/sdk/extensions";
import { createReactView, type ReactViewProps } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { type ComponentType, useEffect, useState } from "react";
import { EditingError } from "./editing-error";
import { type ExampleHost, type ExampleProps, type ExampleViewInput, ViewContext } from "./view-context";

export const viewBackgrounds = {
  sidenav: "var(--chakra-colors-vscode-sideBar-background, var(--chakra-colors-bg-panel))",
  activity: "var(--chakra-colors-vscode-activityBar-background, var(--chakra-colors-bg-muted))",
  // The showcases draw every docked panel on the editor background.
  editor: "var(--chakra-colors-bg)",
  status: "transparent",
};

interface ExampleStoreConnection {
  retry?(): Promise<void>;
  connect(host: GuestHost, onError: (error: unknown) => void, onReady?: (ready?: boolean) => void): () => void;
}
interface ExampleScreen {
  Component: ComponentType<{ input: ExampleViewInput }>;
  store?: ExampleStoreConnection;
  background?: string;
}
/** Connects an example's store to the host, then shows its component with the shared input. */
export const ExampleRoot = ({
  Component,
  store,
  background,
  host: bridge,
  page,
  props,
  t,
}: ExampleScreen & ReactViewProps<ExampleProps>) => {
  const [host] = useState<ExampleHost>(() => ({
    bridge,
    page,
    navigate: (target) => bridge.call("navigation.open", { target }),
  }));
  const [error, setError] = useState<string>();
  const [ready, setReady] = useState(!store);
  useEffect(
    () =>
      store?.connect(
        bridge,
        (error) => setError(String(error)),
        (ready = true) => {
          setReady(ready);
          if (ready) setError(undefined);
        },
      ),
    [bridge, store],
  );
  const input: ExampleViewInput = {
    host,
    projectId: props.projectId,
    resource: props.resource ?? props.pageLocation?.resource,
    t,
  };
  return (
    <ChakraProvider value={psTheme}>
      <ViewContext value={input}>
        <Box h="100dvh" w="full" display="flex" flexDirection="column" overflow="hidden" color="fg" bg={background}>
          {error && store?.retry ? <EditingError error={error} retry={() => store.retry!()} /> : null}
          {error && !store?.retry ? (
            <Text role="alert" color="fg.error" p="sm">
              {error}
            </Text>
          ) : null}
          <Box flex="1" minH="0" minW="0">
            {ready ? <Component input={input} /> : null}
          </Box>
        </Box>
      </ViewContext>
    </ChakraProvider>
  );
};
export const createExampleView = (
  Component: ExampleScreen["Component"],
  store?: ExampleStoreConnection,
  background?: string,
) =>
  createReactView<ExampleProps>((view) => (
    <ExampleRoot {...view} Component={Component} store={store} background={background} />
  ));
