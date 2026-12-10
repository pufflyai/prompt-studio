import { Box, Button, HStack, IconButton, Input, Stack, Tabs, Text, Textarea } from "@chakra-ui/react";
import { File, Folder, GitBranch, Plus } from "lucide-react";
import { useState } from "react";
import { DataTable } from "@/components/data-table";
import { DeleteConfirmationModal } from "@/components/overlays/delete-confirmation-modal";
import { SearchableMenu } from "@/components/overlays/searchable-menu";
import { AlertMessage } from "@/components/primitives/alert";
import { Checkbox } from "@/components/primitives/checkbox";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { Switch } from "@/components/primitives/switch";
import { TreeList } from "@/components/tree-list/tree-list";
import { Wrapper as KanbanBoard } from "../recipes/kanban/kanban-renderer-story-wrappers";
import { tableRows } from "./data-table/data-table.story-fixtures";
import { GalleryCard, GallerySection } from "./foundations/section-layout";

const DialogExample = () => {
  const [open, setOpen] = useState(false);
  return (
    <Box>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Open dialog
      </Button>
      <DeleteConfirmationModal
        open={open}
        onClose={() => setOpen(false)}
        onDelete={() => setOpen(false)}
        headline="Delete ticket?"
        notificationText="Deleting this ticket removes its history. This cannot be undone."
        buttonText="Delete ticket"
      />
    </Box>
  );
};

const files = [
  {
    id: "files",
    label: "Files",
    nodes: [
      {
        id: "src",
        label: "src",
        rowVariant: "file" as const,
        icon: <Folder />,
        children: [
          { id: "src/index.ts", label: "index.ts", rowVariant: "file" as const, icon: <File /> },
          { id: "src/theme.ts", label: "theme.ts", rowVariant: "file" as const, icon: <File /> },
        ],
      },
      { id: "README.md", label: "README.md", rowVariant: "file" as const, icon: <File /> },
    ],
  },
];

/**
 * The core controls a theme's shape settings reach: radius, fonts, spacing, border width and bevels.
 * Compare it in the retro themes, or in any installed theme through the frame's Theme menu.
 */
export const RetroControls = () => (
  <Stack gap="xl">
    <GallerySection title="Actions and fields">
      <GalleryCard title="Buttons" names={["Button", "IconButton"]}>
        <HStack gap="xs" flexWrap="wrap">
          <Button variant="primary">Primary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="subtle">Subtle</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Delete</Button>
          <Button variant="outline" disabled>
            Disabled
          </Button>
          <IconButton aria-label="Add" variant="outline">
            <Plus />
          </IconButton>
        </HStack>
      </GalleryCard>
      <GalleryCard title="Inputs" names={["Input", "Textarea"]}>
        <Input aria-label="Search tickets" placeholder="Search tickets" />
        <Textarea aria-label="Description" placeholder="Describe the change" />
      </GalleryCard>
      <GalleryCard title="Choices" names={["Checkbox", "Switch"]}>
        <Checkbox defaultChecked>Notify me</Checkbox>
        <Checkbox disabled>Unavailable</Checkbox>
        <Switch defaultChecked>Sync files</Switch>
      </GalleryCard>
    </GallerySection>
    <GallerySection title="Navigation and feedback">
      <GalleryCard title="Tabs" names={["Tabs"]}>
        <Tabs.Root defaultValue="general">
          <Tabs.List>
            <Tabs.Trigger value="general">General</Tabs.Trigger>
            <Tabs.Trigger value="display">Display</Tabs.Trigger>
            <Tabs.Trigger value="advanced">Advanced</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="general">General settings</Tabs.Content>
          <Tabs.Content value="display">Display settings</Tabs.Content>
          <Tabs.Content value="advanced">Advanced settings</Tabs.Content>
        </Tabs.Root>
      </GalleryCard>
      <GalleryCard title="Alert" names={["AlertMessage"]}>
        <AlertMessage status="warning" title="Sync is paused while offline">
          Changes are saved on this device.
        </AlertMessage>
      </GalleryCard>
      <GalleryCard title="Dialog and menu" names={["DeleteConfirmationModal", "SearchableMenu"]}>
        <HStack gap="xs">
          <DialogExample />
          <SearchableMenu
            trigger={<Button variant="outline">Select branch</Button>}
            items={[
              { id: "main", label: "main", icon: GitBranch, isSelected: true },
              { id: "feature", label: "feature/retro", icon: GitBranch },
              { id: "release", label: "release/locked", icon: GitBranch, isDisabled: true },
            ]}
            searchPlaceholder="Search branches"
            emptyState="No branches found"
          />
        </HStack>
      </GalleryCard>
      <GalleryCard title="Scroll area" names={["ScrollArea"]}>
        <ScrollArea h="32" borderWidth="1px" borderColor="border">
          <Stack p="xs" gap="xs">
            {Array.from({ length: 12 }, (_, index) => (
              <Text key={index}>Activity entry {index + 1}</Text>
            ))}
          </Stack>
        </ScrollArea>
      </GalleryCard>
      <GalleryCard title="Tree list" names={["TreeList"]}>
        <Box h="32">
          <TreeList
            sections={files}
            expandedNodeIds={["src"]}
            expandedSectionIds={["files"]}
            activeNodeId="src/theme.ts"
            nodeGap="0"
          />
        </Box>
      </GalleryCard>
    </GallerySection>
    <GallerySection title="Collections">
      <GalleryCard title="Data table" names={["DataTable"]} gridColumn="1 / -1">
        <Box h="80">
          <DataTable data={tableRows} hiddenColumns={["id"]} toolbarStorageKey="preview-retro-data-table" />
        </Box>
      </GalleryCard>
      <GalleryCard title="Kanban" names={["KanbanRenderer"]} gridColumn="1 / -1">
        <Box h="lg">
          <KanbanBoard storageKey="preview-retro-kanban" />
        </Box>
      </GalleryCard>
    </GallerySection>
  </Stack>
);
