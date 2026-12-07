import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { HelpCircle, Plus } from "lucide-react";
import { useState } from "react";
import { TreeList } from "./tree-list";

const MenuTree = () => {
  const [selected, setSelected] = useState("Choose Help with the pointer or keyboard.");
  const [expandedNodeIds, setExpandedNodeIds] = useState<string[]>([]);
  const menuItems = [{ id: "docs", label: "Documentation", onAction: () => setSelected("Documentation selected") }];
  return (
    <div style={{ width: "100%" }}>
      <TreeList
        expandedNodeIds={expandedNodeIds}
        onToggleNode={(id) =>
          setExpandedNodeIds((ids) => (ids.includes(id) ? ids.filter((key) => key !== id) : [...ids, id]))
        }
        sections={[
          {
            id: "navigation",
            nodes: [
              { id: "help", label: "Help", icon: <HelpCircle />, menuItems, contextMenuItems: menuItems },
              {
                id: "folder",
                label: "Folder",
                children: [{ id: "child", label: "Child" }],
                actions: [
                  { id: "add", label: "Add item", icon: <Plus />, onAction: () => setSelected("Add item selected") },
                ],
              },
            ],
          },
        ]}
      />
      <p>{selected}</p>
    </div>
  );
};
const meta = {
  title: "UI V1/Design system/Components/Data display/Tree list/Menu rows",
  component: MenuTree,
} satisfies CanvasMeta<typeof MenuTree>;
export default meta;
export const MenuAndBranch: CanvasFrame<typeof meta> = {
  id: "components-tree-list-menu-rows--menu-and-branch",
};
export const FooterMenu: CanvasFrame<typeof meta> = {
  id: "components-tree-list-menu-rows--footer-menu",
  render: () => (
    <div style={{ height: "20rem", display: "flex", alignItems: "flex-end", padding: "var(--pstdio-space-xl)" }}>
      <div style={{ width: "20rem" }}>
        <TreeList
          sections={[
            {
              id: "footer",
              nodes: [
                {
                  id: "help-footer",
                  label: "Help",
                  icon: <HelpCircle />,
                  menuPlacement: "top-start",
                  menuItems: [{ id: "docs", label: "Documentation" }],
                },
              ],
            },
          ]}
        />
      </div>
    </div>
  ),
};

const SectionActionTree = () => {
  const [expanded, setExpanded] = useState(true);
  const [added, setAdded] = useState(false);
  return (
    <TreeList
      expandedSectionIds={expanded ? ["items"] : []}
      onToggleSection={() => setExpanded(!expanded)}
      sections={[
        {
          id: "items",
          label: "Items",
          actions: [{ id: "add", label: "Add item", icon: <Plus />, onAction: () => setAdded(true) }],
          nodes: added
            ? [
                { id: "original", label: "Original" },
                { id: "new", label: "New item" },
              ]
            : [{ id: "original", label: "Original" }],
        },
      ]}
    />
  );
};

export const SectionAction: CanvasFrame<typeof meta> = {
  id: "components-tree-list-menu-rows--section-action",
  render: () => <SectionActionTree />,
};
