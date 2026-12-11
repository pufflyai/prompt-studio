import { ScrollArea } from "@/components/primitives/scroll-area";
import { TreeList } from "@/components/tree-list/tree-list";
import { createExamples } from "../../create-examples";

const meta = {};
export const ResourceGroups = () => (
  <ScrollArea h="md">
    <TreeList
      sectionGap="4"
      expandedSectionIds={["workspaces"]}
      sections={[
        {
          id: "workspaces",
          label: "Workspaces",
          collapsible: false,
          nodes: [{ id: "ws", label: "WS-42 Fix navigation" }],
        },
        {
          id: "resources",
          nodes: [
            {
              id: "tickets",
              label: "Tickets",
              collapsible: false,
              children: [{ id: "ticket", label: "PS-1258 Fix navigation" }],
            },
            {
              id: "pull-requests",
              label: "Pull requests",
              collapsible: false,
              children: [
                { id: "pr-1", label: "Fix release checks" },
                { id: "pr-2", label: "Update fixtures" },
              ],
            },
            { id: "notes", label: "Notes", collapsible: false, children: [{ id: "note", label: "Release checklist" }] },
          ],
        },
      ]}
    />
  </ScrollArea>
);

export const TreeListFixedGroupsExamples = createExamples(meta, { ResourceGroups });
