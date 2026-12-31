import { Button, ChakraProvider, Stack, Text } from "@chakra-ui/react";
import { psTheme } from "@pstdio/ui";
import { useState } from "react";
import type { DeployedMachineRow } from "./deployed-machines-commands";
import { DeployedMachinesTable } from "./deployed-machines-table";
import { Users as UsersPreview } from "./deployed-users.examples";
import { ServiceLogs as ServiceLogsPreview } from "./relay/logs-webview.examples";

export default { title: "Extensions/Cloud Control/Deployment" };

const completed: DeployedMachineRow = {
  id: "test",
  name: "Completed test run",
  state: "succeeded",
  status: "Completed",
  reason: "completed",
  template: "test-runner",
  version: "3",
  createdAt: "2026-12-14T07:45:00Z",
  canStop: false,
  resource: { extensionId: "pstdio.cloud-control", type: "deployed-machine", id: "test" },
};

const rows: DeployedMachineRow[] = [
  {
    id: "preview",
    name: "Web preview",
    state: "ready",
    status: "Ready",
    reason: "",
    template: "web-preview",
    version: "2",
    createdAt: "2026-12-14T08:30:00Z",
    canStop: true,
    resource: { extensionId: "pstdio.cloud-control", type: "deployed-machine", id: "preview" },
  },
  completed,
  ...Array.from({ length: 30 }, (_, index) => {
    const id = `test-${index + 1}`;
    return {
      ...completed,
      id,
      name: `Archived workspace ${index + 1}`,
      version: "",
      resource: { ...completed.resource, id },
    };
  }),
];

export function Machines() {
  const [action, setAction] = useState("");
  return (
    <ChakraProvider value={psTheme}>
      <Stack h="3xl" gap="sm" w="full" overflow="hidden">
        <DeployedMachinesTable
          actions={
            <>
              <Button size="xs" onClick={() => setAction("Launch")}>
                Launch workspace
              </Button>
              <Button size="xs" variant="ghost" onClick={() => setAction("Refresh")}>
                Refresh
              </Button>
            </>
          }
          rows={rows}
          locale="en"
          t={(_key, fallback) => fallback}
          onOpen={(row) => setAction(`Opened ${row.name}`)}
          onShutdown={(row) => setAction(`Requested shutdown for ${row.name}`)}
        />
        <Text role="status" aria-label="Selected machine action">
          {action}
        </Text>
      </Stack>
    </ChakraProvider>
  );
}

export const Users = { name: "Users", render: () => <UsersPreview /> };

export const ServiceLogs = { name: "Service logs", render: () => <ServiceLogsPreview /> };
