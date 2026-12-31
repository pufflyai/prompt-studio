import { Box, Flex, IconButton, Stack, Text, Textarea } from "@chakra-ui/react";
import { DeleteConfirmationModal, getIconComponent, Header, TreeList } from "@pstdio/ui";
import { ViewSearchField } from "@pstdio/ui/collection-view";
import { useState } from "react";

const Files = getIconComponent("files");
const Back = getIconComponent("arrow-left");
const Forward = getIconComponent("arrow-right");
const File = getIconComponent("file");
const Folder = getIconComponent("folder");

export default {
  title: "Product/Files/File explorer",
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
  return (
    <Stack h="full" minH="0" gap="0">
      <Header gap="2xs" borderBottomWidth="1px" borderColor="border.subtle">
        <IconButton
          aria-label="Files"
          aria-expanded={open}
          size="xs"
          variant={open ? "subtle" : "ghost"}
          onClick={() => setOpen(!open)}
        >
          <Files />
        </IconButton>
        {open && (
          <>
            <IconButton aria-label="Back" size="2xs" variant="ghost" disabled>
              <Back />
            </IconButton>
            <IconButton aria-label="Forward" size="2xs" variant="ghost" disabled>
              <Forward />
            </IconButton>
            <ViewSearchField value={search} onValueChange={setSearch} />
          </>
        )}
        <File />
        <Text textStyle="label/S/regular" color="fg.muted" truncate>
          {selected}
        </Text>
      </Header>
      <Flex flex="1" minH="0">
        {open && (
          <Box w="2xs" display="flex" flexDirection="column" borderRightWidth="1px" borderColor="border.subtle">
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
        <Box flex="1" minH="0" minW="0">
          {/* Canvas frames use blob URLs, so the editor cannot resolve its worker scripts. */}
          <Textarea
            key={selected}
            aria-label={selected}
            h="full"
            fontFamily="mono"
            variant="subtle"
            resize="none"
            bg="bg"
            defaultValue={
              selected === "README.md" ? "# Project files\n\nThe editor stays open during confirmation.\n" : "# Notes\n"
            }
          />
        </Box>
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
