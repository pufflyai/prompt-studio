import { Box, Button, CloseButton, Input, Tabs, Text } from "@chakra-ui/react";
import { Breadcrumb, ScopedDialog as Dialog, getIconComponent, Portal, TreeList } from "@pstdio/ui";
import { CodeEditor, DiffViewer } from "@pstdio/ui/diff";
import { ResourceListRenderer } from "@pstdio/ui/kanban-renderer";
import { useState } from "react";

export default {
  title: "Extensions/Workspaces/Workspaces extension",
  fullscreen: true,
  description:
    "The ordinary Workspaces extension owns presentation; native editors, trees and diff rendering stay shared.",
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
    <div style={{ display: "flex", flexDirection: "column", height: "100%", gap: 0, minHeight: 0 }}>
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
    </div>
  );
};
export const GroupedByDevice = () => <WorkspacesPreview />;
export const Compact = () => <WorkspacesPreview compact />;

export const ProjectFiles = () => {
  const [selected, setSelected] = useState("README.md");
  const [expanded, setExpanded] = useState<string[]>(["src"]);
  return (
    <div style={{ display: "flex", height: "100%", minHeight: 0 }}>
      <Box w="2xs" borderRightWidth="1px" borderColor="border.subtle">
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
              ],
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
      <div style={{ display: "flex", flexDirection: "column", flex: "1", minWidth: 0, gap: 0 }}>
        <p
          style={{
            paddingInline: "var(--pstdio-space-xl)",
            paddingBlock: "var(--pstdio-space-lg)",
            color: "var(--ui-muted-foreground)",
          }}
        >
          {selected}
        </p>
        <div style={{ flex: "1", minHeight: 0 }}>
          <CodeEditor
            key={selected}
            language={selected.endsWith(".ts") ? "typescript" : "markdown"}
            fileName={selected}
            defaultCode={
              selected.endsWith(".ts")
                ? "export const ready = true;\n"
                : "# Project files\n\nThe project folder has no Changes tab.\n"
            }
            isEditable
            showLineNumbers
          />
        </div>
      </div>
    </div>
  );
};

export const WorktreeChanges = () => (
  <div style={{ height: "100%", minHeight: 0 }}>
    <DiffViewer
      diffs={[
        {
          change: "modified",
          oldPath: "src/index.ts",
          newPath: "src/index.ts",
          oldContent: "export const ready = false;\n",
          newContent: "export const ready = true;\n",
          additions: 1,
          deletions: 1,
        },
      ]}
      changedFilePaths={["src/index.ts"]}
      defaultSelectedPath="src/index.ts"
    />
  </div>
);

const CreateWorkspaceForm = (props: { onCreate: (name: string) => void }) => {
  const [name, setName] = useState("");
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "var(--pstdio-space-xl)",
        paddingBlock: "var(--pstdio-space-xl)",
      }}
    >
      <p>Git worktree</p>
      <Input
        aria-label="Workspace name"
        placeholder="Workspace name"
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Button variant="primary" disabled={!name.trim()} onClick={() => props.onCreate(name.trim())}>
        <Plus /> Create workspace
      </Button>
    </div>
  );
};
export const CreateWorkspaceModal = () => <WorkspacesPreview initial="create" />;

export const WorkspaceFilesAndChanges = () => (
  <Tabs.Root defaultValue="files" h="full" display="flex" flexDirection="column" minH="0" size="sm">
    <Tabs.List>
      <Tabs.Trigger value="files">Files</Tabs.Trigger>
      <Tabs.Trigger value="changes">Changes</Tabs.Trigger>
    </Tabs.List>
    <Tabs.Content value="files" flex="1" minH="0" p="0">
      <ProjectFiles />
    </Tabs.Content>
    <Tabs.Content value="changes" flex="1" minH="0" p="0">
      <WorktreeChanges />
    </Tabs.Content>
  </Tabs.Root>
);
