import { Box } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import { TreeList, type TreeListNode } from "@pstdio/ui";
import { FileText, Folder } from "lucide-react";
import { useState } from "react";

type Kind = "file" | "folder" | "note";
type Item = { id: string; parent: string; name: string; kind: Kind };

const names = { file: "File name", folder: "Folder name", note: "Title" };
const icon = (kind: Kind) => (kind === "folder" ? <Folder /> : <FileText />);

export default {
  title: "Proposals/PS-1492 Inline tree editing",
  description: "Right-click a row to add or rename an item. Enter saves and Escape cancels.",
} satisfies CanvasMeta;

export const InlineEditing = () => {
  const [items, setItems] = useState<Item[]>([
    { id: "readme", parent: "files", name: "README.md", kind: "file" },
    { id: "drafts", parent: "notes", name: "Drafts", kind: "folder" },
    { id: "checklist", parent: "drafts", name: "Launch checklist", kind: "note" },
  ]);
  const [editing, setEditing] = useState<Item>();
  const [expanded, setExpanded] = useState(["files", "notes"]);
  const start = (kind: Kind, parent: string) => {
    setExpanded((previous) => (previous.includes(parent) ? previous : [...previous, parent]));
    setEditing({ id: String(items.length), parent, name: "", kind });
  };
  const editor = (item: Item) => ({
    ariaLabel: names[item.kind],
    defaultValue: item.name,
    onCancel: () => setEditing(undefined),
    onCommit: (name: string) => {
      if (!name && item.kind !== "note") throw new Error(`${names[item.kind]} is required.`);
      const title = name || "New note";
      if (items.some((other) => other.id !== item.id && other.parent === item.parent && other.name === title))
        throw new Error("That name is already in use.");
      const saved = { ...item, name: title };
      setItems((previous) =>
        previous.some((other) => other.id === item.id)
          ? previous.map((other) => (other.id === item.id ? saved : other))
          : [...previous, saved],
      );
      setEditing(undefined);
    },
  });
  const children = (parent: string): TreeListNode[] => {
    const rows = items
      .filter((item) => item.parent === parent)
      .map((item) => ({
        id: item.id,
        label: item.name,
        icon: icon(item.kind),
        isContainer: item.kind === "folder",
        inlineInput: editing?.id === item.id ? editor(item) : undefined,
        contextMenuItems: [
          { id: "rename", label: "Rename", onAction: () => setEditing(item) },
          ...(item.kind === "folder"
            ? [{ id: "note", label: "New note", onAction: () => start("note", item.id) }]
            : []),
        ],
        children: children(item.id),
      }));
    if (!editing || editing.parent !== parent || rows.some((row) => row.id === editing.id)) return rows;
    return [{ id: editing.id, label: "", icon: icon(editing.kind), inlineInput: editor(editing) }, ...rows];
  };
  const root = (id: string, label: string, kind: Kind) => ({
    id,
    label,
    icon: <Folder />,
    isContainer: true,
    contextMenuItems: [
      { id: kind, label: `New ${kind}`, onAction: () => start(kind, id) },
      { id: "folder", label: "New folder", onAction: () => start("folder", id) },
    ],
    children: children(id),
  });
  return (
    <Box w="xs">
      <TreeList
        rowVariant="compact"
        sections={[{ id: "navigation", nodes: [root("files", "Files", "file"), root("notes", "Notes", "note")] }]}
        expandedNodeIds={expanded}
        onToggleNode={(id) =>
          setExpanded((previous) =>
            previous.includes(id) ? previous.filter((nodeId) => nodeId !== id) : [...previous, id],
          )
        }
      />
    </Box>
  );
};
