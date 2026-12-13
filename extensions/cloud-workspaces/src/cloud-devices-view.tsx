import "@pstdio/ui/style.css";
import { HStack, Icon, Stack, Text } from "@chakra-ui/react";
import { createWebviewClient, defineExtensionView } from "@pstdio/sdk/extensions";
import {
  useScopedQueries,
  useWebviewCommandQuery,
  useWebviewScope,
  useWebviewVisibility,
} from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme, resolveIconComponent, ScrollArea, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { createRoot } from "react-dom/client";

export default defineExtensionView({
  render({ host, mount, t }) {
    const client = createWebviewClient(host);
    const root = createRoot(mount);

    function Devices() {
      useWebviewScope(client.queries);
      const visible = useWebviewVisibility();
      const account = useWebviewCommandQuery(client.account.query({ service: "status" }), visible);
      const login = account.data?.login;
      const query = login
        ? client.account.query({ service: "devices", accountId: login.accountId, managerOrigin: login.managerOrigin })
        : undefined;
      const devices = useScopedQueries(query ? [query] : [], visible)[0];
      const error = account.error ?? devices?.error;

      return (
        <ScrollArea h="full">
          <Stack gap="md" px="lg" pb="lg" maxW="3xl" w="full" mx="auto">
            <SimpleCard>
              <SimpleCardBody>
                <Stack gap="md">
                  <HStack gap="xs">
                    <Icon as={resolveIconComponent("monitor")} boxSize="4" aria-hidden="true" />
                    <Text textStyle="label/M/medium">{t("cloud-workspaces.devices", "Your devices")}</Text>
                  </HStack>
                  {error ? (
                    <Text role="alert" color="fg.error">
                      {error.message}
                    </Text>
                  ) : account.data && !login ? (
                    <Text color="fg.muted">
                      {t("cloud-workspaces.devices-sign-in", "Sign in from Cloud settings to see your devices.")}
                    </Text>
                  ) : !devices?.data ? (
                    <Text role="status" color="fg.muted">
                      {t("cloud-workspaces.devices-loading", "Loading devices…")}
                    </Text>
                  ) : (
                    devices.data.map((device) => (
                      <HStack key={device.id} gap="sm">
                        <Icon
                          as={resolveIconComponent(device.current ? "laptop" : "monitor")}
                          boxSize="4"
                          aria-hidden="true"
                        />
                        <Stack gap="2xs">
                          <Text>{device.name}</Text>
                          <Text textStyle="label/S/regular" color="fg.muted">
                            {device.current
                              ? t("cloud-workspaces.this-device", "This device")
                              : device.online
                                ? t("cloud-workspaces.device-online", "Online")
                                : t("cloud-workspaces.device-offline", "Offline")}
                          </Text>
                        </Stack>
                      </HStack>
                    ))
                  )}
                </Stack>
              </SimpleCardBody>
            </SimpleCard>
          </Stack>
        </ScrollArea>
      );
    }

    root.render(
      <ChakraProvider value={psTheme}>
        <Devices />
      </ChakraProvider>,
    );
    return () => root.unmount();
  },
});
