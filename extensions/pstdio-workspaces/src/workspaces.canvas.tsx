import { Box, Button, CloseButton, Flex, Icon, IconButton, Input, Stack, Tabs, Text, Textarea } from "@chakra-ui/react";
import {
  Breadcrumb,
  ScopedDialog as Dialog,
  getIconComponent,
  Header,
  ScopedPopover as Popover,
  Portal,
  TreeList,
} from "@pstdio/ui";
import { ViewSearchField } from "@pstdio/ui/collection-view";
import { ResourceListRenderer } from "@pstdio/ui/kanban-renderer";
import { useState } from "react";
import {
  ChangesWithoutOptions as ChangesWithoutOptionsPreview,
  CreateWorkspaceModal as CreateFromDevicePreview,
  DeviceContextMenu as DeviceContextMenuPreview,
} from "../.canvas/device-menus.examples";

export default {
  title: "Extensions/Workspaces/Overview",
  fullscreen: true,
  description:
    "The ordinary Workspaces extension owns presentation. Native editors, trees and diff rendering stay shared.",
};

const Plus = getIconComponent("plus");

const attributes = [
  {
    id: "device",
    label: "Device",
    groupable: true,
    filterable: true,
    type: {
      kind: "enum" as const,
      options: [
        { value: "local", label: "MacBook Pro", icon: "monitor" },
        { value: "online", label: "Studio iMac", icon: "monitor" },
        { value: "offline", label: "Build box", icon: "monitor" },
      ],
    },
  },
  { id: "type", label: "Type", type: { kind: "string" as const }, displayable: true, groupable: true },
  { id: "date", label: "Created", type: { kind: "date" as const }, sortable: true, displayable: true },
];
const rows = [
  {
    id: "project",
    title: "Project folder",
    icon: "folder",
    attributes: { id: "WS-1", device: "local", type: "Project folder", date: "2026-11-01" },
  },
  {
    id: "local",
    title: "Extract workspace presentation",
    icon: "git-branch",
    attributes: { id: "PS-61_A1", device: "local", type: "Git worktree", date: "2026-11-04" },
  },
  {
    id: "remote",
    title: "Review search changes",
    icon: "git-branch",
    attributes: { id: "PS-72_A1", device: "online", type: "Git worktree", date: "2026-11-03" },
  },
  {
    id: "offline",
    title: "Build release",
    icon: "git-branch",
    attributes: { id: "WS-4", device: "offline", type: "Git worktree", date: "2026-11-01" },
  },
];
const WorkspacesPreview = (props: { compact?: boolean; initial?: "create" }) => {
  const [opened, setOpened] = useState("");
  const [dialog, setDialog] = useState<"create" | undefined>(props.initial);
  const listAttributes = attributes.map((attribute) => ({
    ...attribute,
    type:
      attribute.type.kind === "enum"
        ? {
            ...attribute.type,
            options: attribute.type.options.map((option) => ({
              ...option,
              contextMenuActions: [
                ...(option.value === "local"
                  ? [{ id: "create", label: "Create workspace", onAction: () => setDialog("create") }]
                  : []),
              ],
            })),
          }
        : attribute.type,
  }));
  return (
    <Stack h="full" gap="0" minH="0">
      <Breadcrumb
        items={[
          {
            title: "Workspaces",
            contextMenuActions: [
              {
                key: "create",
                label: "Create workspace",
                icon: <Plus />,
                onClick: () => setDialog("create"),
              },
            ],
          },
        ]}
      />
      <ResourceListRenderer
        storageKey={props.compact ? "ps61-proposal-compact" : "workspaces-grouped-flat"}
        attributes={listAttributes}
        rows={rows}
        defaultSettings={{
          viewMode: "list",
          columnGrouping: props.compact ? "none" : "device",
          showChildren: false,
          displayProperties: ["type", "date"],
        }}
        onRowClick={(row) => setOpened(row.title)}
        getRowContextMenuActions={(row) =>
          row.id === "remote" || row.id === "offline"
            ? [{ key: "history", label: "Open session history", onClick: () => setOpened(row.title) }]
            : [
                { key: "open", label: "Open", onClick: () => setOpened(row.title) },
                { key: "rename", label: "Rename", onClick: () => setOpened(`Rename ${row.title}`) },
              ]
        }
      />
      <Dialog.Root
        open={Boolean(dialog)}
        size="lg"
        scrollBehavior="inside"
        onOpenChange={({ open }) => !open && setDialog(undefined)}
      >
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Create workspace</Dialog.Title>
                <Dialog.CloseTrigger asChild>
                  <CloseButton size="sm" />
                </Dialog.CloseTrigger>
              </Dialog.Header>
              <Dialog.Body>
                <CreateWorkspaceForm
                  onCreate={(name) => {
                    setOpened(`Created ${name}`);
                    setDialog(undefined);
                  }}
                />
              </Dialog.Body>
              <Dialog.Footer>
                <Button size="sm" variant="ghost" onClick={() => setDialog(undefined)}>
                  Cancel
                </Button>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
      {opened && (
        <Text aria-live="polite" px="md" py="sm">
          {opened}
        </Text>
      )}
    </Stack>
  );
};
export const GroupedByDevice = () => <WorkspacesPreview />;
export const Compact = () => <WorkspacesPreview compact />;

const PanelOpen = getIconComponent("panel-left-open");
const PanelClose = getIconComponent("panel-left-close");
const File = getIconComponent("file");
const Link = getIconComponent("link");

const FilePreview = ({ workspace }: { workspace: boolean }) => {
  const [tree, setTree] = useState(true);
  const [links, setLinks] = useState(false);
  const [tab, setTab] = useState("files");
  const [filter, setFilter] = useState("");
  const matches = (path: string) => path.toLowerCase().includes(filter.toLowerCase());
  const [selected, setSelected] = useState("README.md");
  const [expanded, setExpanded] = useState<string[]>(["src"]);
  const toggle = (
    <IconButton
      aria-label={tree ? "Close Files" : "Open Files"}
      aria-expanded={tree}
      size="2xs"
      variant="ghost"
      onClick={() => setTree(!tree)}
    >
      {tree ? <Icon as={PanelClose} boxSize="14px" /> : <Icon as={PanelOpen} boxSize="14px" />}
    </IconButton>
  );
  return (
    <Tabs.Root
      value={tab}
      onValueChange={({ value }) => setTab(value)}
      h="full"
      display="flex"
      flexDirection="column"
      minH="0"
      size="sm"
    >
      <Header aria-label="Main" flexShrink={0} justify="space-between">
        <Text textStyle="label/M/medium">{workspace ? "Workspaces / WS-1" : "Files / Project folder"}</Text>
      </Header>
      {workspace && (
        <Header gap="2xs" borderBottomWidth="1px" borderColor="border.subtle">
          <Tabs.List>
            <Tabs.Trigger value="files">Files</Tabs.Trigger>
            <Tabs.Trigger value="changes">Changes</Tabs.Trigger>
          </Tabs.List>
          <Popover.Root
            open={links}
            onOpenChange={({ open }) => setLinks(open)}
            positioning={{ placement: "bottom-end" }}
            lazyMount
            unmountOnExit
          >
            <Popover.Trigger asChild>
              <IconButton aria-label="Related resources" ms="auto" size="xs" variant={links ? "subtle" : "ghost"}>
                <Link />
              </IconButton>
            </Popover.Trigger>
            <Portal>
              <Popover.Positioner>
                <Popover.Content
                  aria-label="Related resources"
                  w="320px"
                  maxW="var(--available-width)"
                  h="min(14rem, var(--available-height))"
                  p="0"
                >
                  <TreeList
                    sections={[
                      {
                        id: "sessions",
                        label: "Sessions",
                        nodes: [{ id: "review", label: "Review changes", icon: "message-circle" }],
                      },
                    ]}
                    expandedSectionIds={["sessions"]}
                  />
                </Popover.Content>
              </Popover.Positioner>
            </Portal>
          </Popover.Root>
        </Header>
      )}
      <Flex flex="1" minH="0">
        <Tabs.Content value="files" flex="1" minH="0" p="0">
          <Flex h="full" minH="0">
            {tree && (
              <Box w="2xs" display="flex" flexDirection="column" borderRightWidth="1px" borderColor="border.subtle">
                <Header variant="narrow" flexShrink={0} gap="2xs" borderBottomWidth="1px" borderColor="border.subtle">
                  {toggle}
                  <ViewSearchField value={filter} onValueChange={setFilter} />
                </Header>
                <TreeList
                  sections={[
                    {
                      id: "files",
                      label: "Files",
                      nodes: [
                        {
                          id: "src",
                          label: "src",
                          icon: "folder",
                          isContainer: true,
                          children: [{ id: "src/index.ts", label: "index.ts", href: "#index" }],
                        },
                        { id: "README.md", label: "README.md", href: "#readme" },
                      ].filter((node) => matches(node.id === "src" ? "src/index.ts" : node.id)),
                    },
                  ]}
                  expandedSectionIds={["files"]}
                  expandedNodeIds={expanded}
                  activeNodeId={selected}
                  onToggleNode={(id) =>
                    setExpanded((ids) => (ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id]))
                  }
                  onNavigate={({ nodeId }) => setSelected(nodeId)}
                />
              </Box>
            )}
            <Flex direction="column" flex="1" minH="0" minW="0">
              <Header variant="narrow" flexShrink={0} gap="2xs" borderBottomWidth="1px" borderColor="border.subtle">
                {!tree && toggle}
                <Icon as={File} boxSize="12px" />
                <Text color="fg.muted" textStyle="label/S/regular" truncate>
                  {selected}
                </Text>
              </Header>
              <Textarea
                key={selected}
                aria-label={selected}
                flex="1"
                minH="0"
                fontFamily="mono"
                variant="subtle"
                resize="none"
                bg="bg"
                defaultValue={
                  selected.endsWith(".ts")
                    ? "export const ready = true;\n"
                    : "# Project files\n\nOpen src/index.ts to inspect the module.\n"
                }
              />
            </Flex>
          </Flex>
        </Tabs.Content>
        {workspace && (
          <Tabs.Content value="changes" flex="1" minH="0" p="0">
            <WorktreeChanges />
          </Tabs.Content>
        )}
      </Flex>
    </Tabs.Root>
  );
};

export const ProjectFiles = () => <FilePreview workspace={false} />;
export const WorkspaceFilesAndChanges = () => <FilePreview workspace />;

export const WorktreeChanges = () => (
  <Stack gap="0">
    <Header>src/index.ts</Header>
    <Text as="pre" bg="bg.error" fontFamily="mono" px="sm">
      - export const ready = false;
    </Text>
    <Text as="pre" bg="bg.success" fontFamily="mono" px="sm">
      + export const ready = true;
    </Text>
  </Stack>
);

const CreateWorkspaceForm = (props: { onCreate: (name: string) => void }) => {
  const [name, setName] = useState("");
  return (
    <Stack gap="md" py="md">
      <Text>Git worktree</Text>
      <Input
        aria-label="Workspace name"
        placeholder="Workspace name"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Button variant="primary" disabled={!name.trim()} onClick={() => props.onCreate(name.trim())}>
        <Plus /> Create workspace
      </Button>
    </Stack>
  );
};
export const CreateWorkspaceModal = () => <WorkspacesPreview initial="create" />;

export const DeviceContextMenu = {
  name: "Device context menu",
  fullscreen: true,
  render: () => <DeviceContextMenuPreview />,
};

export const CreateFromDevice = {
  name: "Create from device menu",
  fullscreen: true,
  render: () => <CreateFromDevicePreview />,
};

export const ChangesWithoutOptions = {
  name: "Changes without options",
  fullscreen: true,
  render: () => (
    <ChangesWithoutOptionsPreview>
      <WorktreeChanges />
    </ChangesWithoutOptionsPreview>
  ),
};
