import { Button, Flex, Stack, Text } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import { useEffect, useState } from "react";
import { DataTable } from "../../components/data-table";

type Availability = "first" | "takeover" | "offline";
const machines = [
  { Machine: "build-linux", Template: "Build", State: "Running", "Created at": "10:14", Reason: "" },
  { Machine: "preview-docs", Template: "Preview", State: "Starting", "Created at": "10:08", Reason: "" },
];

function Machines({ availability }: { availability: Availability }) {
  const [refreshing, setRefreshing] = useState(false);
  const [completed, setCompleted] = useState(false);
  const device = availability === "takeover" ? "Studio desktop" : "Work laptop";
  useEffect(() => {
    if (!refreshing) return;
    if (availability === "offline") {
      setRefreshing(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setCompleted(true);
      setRefreshing(false);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [availability, refreshing]);
  const status = refreshing ? `Refreshing on ${device}…` : `Last refreshed at ${completed ? "10:46" : "10:42"}`;
  const rows = completed ? machines.map((row) => ({ ...row, State: "Running" })) : machines;
  return (
    <Stack gap="sm" p="md" h="full" bg="bg">
      <Flex align="center" gap="sm" wrap="wrap">
        <Text fontWeight="semibold">Machines</Text>
        <Button
          size="xs"
          variant="outline"
          disabled={refreshing || availability === "offline"}
          onClick={() => setRefreshing(true)}
        >
          Refresh
        </Button>
        <Text textStyle="sm" color="fg.muted" role="status">
          {status}
          {availability === "offline" ? " · Connected devices offline" : ""}
        </Text>
      </Flex>
      <DataTable data={rows} />
    </Stack>
  );
}

export default {
  title: "Proposals/PS-317 Extension data sources",
  component: Machines,
  fullscreen: true,
  args: { availability: "first" },
  controls: {
    availability: {
      type: "select",
      label: "Available importer",
      options: [
        { value: "first", label: "Work laptop" },
        { value: "takeover", label: "Studio desktop after takeover" },
        { value: "offline", label: "Both offline" },
      ],
    },
  },
} satisfies CanvasMeta<typeof Machines>;

export const MachineInventory = { name: "Machine inventory across devices" };
