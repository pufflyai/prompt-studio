import { Box, Button, Flex, Stack, Text } from "@chakra-ui/react";
import { Breadcrumb } from "@pstdio/ui";
import { ResourceListRenderer } from "@pstdio/ui/kanban-renderer";
import { useState } from "react";

export default { title: "Proposals/PS-1519 Workspace attachments", fullscreen: true };

const attributes = [
  { id: "owner", label: "Owner", type: { kind: "string" as const }, displayable: true },
  { id: "status", label: "Status", type: { kind: "string" as const }, displayable: true },
];

const initialRows = [
  {
    id: "preview",
    title: "Development preview",
    icon: "globe",
    attributes: { owner: "Preview tools", status: "Attached" },
  },
  { id: "scratch", title: "Fixture files", icon: "folder", attributes: { owner: "Test runner", status: "Attached" } },
  {
    id: "service",
    title: "Staging service",
    icon: "cloud",
    attributes: { owner: "Hosting tools", status: "Cleanup failed" },
  },
];

export function WorkspaceAttachments() {
  const rows = initialRows;
  const [selected, setSelected] = useState<string>();
  const selectedRow = rows.find((row) => row.id === selected);

  const [opened, setOpened] = useState(false);

  return (
    <Stack h="full" minH="0" gap="0">
      <Breadcrumb items={[{ title: "Workspaces" }, { title: "Preview customer portal" }, { title: "Attachments" }]} />
      <Flex align="center" justify="space-between" px="4" py="2">
        <Text fontWeight="medium">Attachments</Text>
        {selectedRow?.id === "preview" ? (
          <Button size="sm" variant="outline" onClick={() => setOpened(true)}>
            Open resource
          </Button>
        ) : null}
      </Flex>
      {opened ? (
        <Text color="fg.muted" px="4">
          Development preview opened
        </Text>
      ) : null}
      {rows.length ? (
        <Box flex="1" minH="0">
          <ResourceListRenderer
            storageKey="ps1519-attachments"
            attributes={attributes}
            rows={rows}
            defaultSettings={{ viewMode: "list", displayProperties: ["owner", "status"], showChildren: false }}
            onRowClick={(row) => {
              setSelected(row.id);
              setOpened(false);
            }}
          />
        </Box>
      ) : (
        <Text color="fg.muted" p="4">
          No workspace attachments
        </Text>
      )}
    </Stack>
  );
}
