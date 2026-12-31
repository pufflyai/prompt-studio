import { Box, Flex, Icon, IconButton, Stack, Text, Textarea } from "@chakra-ui/react";
import { DeleteConfirmationModal, getIconComponent, Header, TreeList } from "@pstdio/ui";
import { ViewSearchField } from "@pstdio/ui/collection-view";
import { useState } from "react";

const PanelOpen = getIconComponent("panel-left-open");
const PanelClose = getIconComponent("panel-left-close");
const File = getIconComponent("file");
const Folder = getIconComponent("folder");

export default {
  title: "Extensions/Files/File explorer",
  fullscreen: true,
  description: "Right-click empty tree space to create an entry. Deletion confirms over the open editor.",
};

export const FileOperations = () => {
  const [open, setOpen] = useState(true);
  const [search, setSearch] = useState("");
  const [files, setFiles] = useState(["README.md", "notes.md"]);
  const [selected, setSelected] = useState("README.md");
  const [creating, setCreating] = useState<"file" | "folder">();
  const [deleting, setDeleting] = useState<string>();
  const actions = (["file", "folder"] as const).map((kind) => ({
    key: `create-${kind}`,
    label: `New ${kind}`,
    onClick: () => setCreating(kind),
  }));
  const toggle = (
    <IconButton
      aria-label={open ? "Close Files" : "Open Files"}
      aria-expanded={open}
      size="2xs"
      variant="ghost"
      onClick={() => setOpen(!open)}
    >
      {open ? <Icon as={PanelClose} boxSize="14px" /> : <Icon as={PanelOpen} boxSize="14px" />}
    </IconButton>
  );
  return (
    <Stack h="full" minH="0" gap="0">
      <Header aria-label="Main" flexShrink={0} justify="space-between">
        <Text textStyle="label/M/medium">Files / Project folder</Text>
      </Header>
      <Flex flex="1" minH="0">
        {open && (
          <Box w="2xs" display="flex" flexDirection="column" borderRightWidth="1px" borderColor="border.subtle">
            <Header variant="narrow" flexShrink={0} gap="2xs" borderBottomWidth="1px" borderColor="border.subtle">
              {toggle}
              <ViewSearchField value={search} onValueChange={setSearch} />
            </Header>
            <TreeList
              backgroundContextActions={actions}
              sections={[
                {
                  id: "files",
                  label: "Files",
                  collapsible: false,
                  inlineInput: creating
                    ? {
                        ariaLabel: creating === "file" ? "File name" : "Folder name",
                        onCommit: (name) => {
                          setFiles((files) => [...files, name]);
                          setCreating(undefined);
                        },
                        onCancel: () => setCreating(undefined),
                      }
                    : undefined,
                  nodes: files
                    .filter((name) => name.includes(search))
                    .map((name) => ({
                      id: name,
                      label: name,
                      isNavigable: true,
                      contextMenuItems: [{ id: "delete", label: "Delete file", onAction: () => setDeleting(name) }],
                    })),
                },
              ]}
              activeNodeId={selected}
              onNavigate={({ nodeId }) => setSelected(nodeId)}
            />
          </Box>
        )}
        <Flex direction="column" flex="1" minH="0" minW="0">
          <Header variant="narrow" flexShrink={0} gap="2xs" borderBottomWidth="1px" borderColor="border.subtle">
            {!open && toggle}
            <Icon as={File} boxSize="12px" />
            <Text color="fg.muted" textStyle="label/S/regular" truncate>
              {selected}
            </Text>
          </Header>
          {/* Canvas frames use blob URLs, so the editor cannot resolve its worker scripts. */}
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
              selected === "README.md" ? "# Project files\n\nThe editor stays open during confirmation.\n" : "# Notes\n"
            }
          />
        </Flex>
      </Flex>
      <DeleteConfirmationModal
        open={Boolean(deleting)}
        headline={`Delete entry: ${deleting}?`}
        notificationText="The entry and its contents will be permanently removed."
        buttonText="Delete"
        onClose={() => setDeleting(undefined)}
        onDelete={() => setFiles((files) => files.filter((file) => file !== deleting))}
      />
    </Stack>
  );
};

export const GitIgnoredEntries = () => {
  const [selected, setSelected] = useState("readme");
  const sections = [
    {
      id: "files",
      label: "Files",
      collapsible: false,
      nodes: [
        { id: "readme", label: "README.md", icon: <File />, isNavigable: true, rowVariant: "file" as const },
        {
          id: "cache",
          label: ".cache",
          icon: <Folder />,
          tone: "muted" as const,
          rowVariant: "file" as const,
          children: [
            {
              id: "cache/data",
              label: "data.json",
              icon: <File />,
              tone: "muted" as const,
              isNavigable: true,
              rowVariant: "file" as const,
            },
          ],
        },
        {
          id: "log",
          label: "debug.log",
          icon: <File />,
          tone: "muted" as const,
          isNavigable: true,
          rowVariant: "file" as const,
        },
      ],
    },
  ];
  return <TreeList sections={sections} activeNodeId={selected} onNavigate={({ nodeId }) => setSelected(nodeId)} />;
};
