import "@pstdio/ui/style.css";
import { Button, ChakraProvider, Flex, HStack, Stack, Text } from "@chakra-ui/react";
import { accountEvents, createWebviewClient, defineExtensionView } from "@pstdio/sdk/extensions";
import { useWebviewScope } from "@pstdio/sdk/extensions/react";
import { psTheme, SegmentedControl } from "@pstdio/ui";
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { commands } from "./commands";
import { LogEntries } from "./log-entries";
import type { WindowRange } from "./model";

export default defineExtensionView({
  render({ mount, host, locale, t }) {
    const client = createWebviewClient<typeof commands>(host);
    const root = createRoot(mount);

    function Logs() {
      const scope = useWebviewScope(client.queries);
      const [revision, setRevision] = useState(0);
      const [range, setRange] = useState<WindowRange>("24h");
      const refresh = useCallback(() => setRevision((value) => value + 1), []);
      useEffect(() => client.events.subscribe(accountEvents.changed, refresh), [refresh]);

      return (
        <Stack h="100dvh" minH="0" gap="0" bg="bg" color="fg">
          <Flex
            p="md"
            flexShrink={0}
            align="center"
            justify="space-between"
            wrap="wrap"
            gap="sm"
            borderBottomWidth="1px"
          >
            <Text textStyle="label/M/medium">
              {t("cloud-workspaces.logs-scope", "Relay and Account Manager failures")}
            </Text>
            <HStack gap="xs">
              <SegmentedControl
                aria-label={t("cloud-workspaces.time-range", "Time range")}
                value={range}
                options={["1h", "24h", "7d"].map((value) => ({ value, label: value }))}
                onValueChange={(value) => setRange(value as WindowRange)}
              />
              <Button size="xs" variant="ghost" onClick={refresh}>
                {t("cloud-workspaces.refresh", "Refresh")}
              </Button>
            </HStack>
          </Flex>
          <LogEntries
            key={`${scope}:${revision}:${range}`}
            readPage={(signal, before) => client.commands["relay.log-page"].query({ range, before }).refresh(signal)}
            locale={locale}
            t={t}
          />
        </Stack>
      );
    }

    root.render(
      <ChakraProvider value={psTheme}>
        <Logs />
      </ChakraProvider>,
    );
    return () => root.unmount();
  },
});
