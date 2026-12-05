import { CollectionActionBar } from "@pstdio/ui-core/collection-action-bar";
import {
  Button,
  DisplayChoice,
  DisplaySection,
  DisplaySwitch,
  EmptyState,
  emptyFilter,
  FilterChips,
  FilterPicker,
  filterCount,
  filterOptions,
  matchesFilter,
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
} from "@pstdio/ui-core/components";
import { type KanbanPlacement, KanbanRenderer } from "@pstdio/ui-core/kanban-renderer";
import { ChartNoAxesColumn, CircleDot, Columns3, Flag, Layers, List, Plus, UserRound } from "lucide-react";
import { useState } from "react";
import { ZiplineDashboard } from "./zipline-dashboard";
import { type Issue, type IssueStatus, stages } from "./zipline-data";

interface CollectionProps {
  issues: Issue[];
  selected: string;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onMove: (id: string, stage: IssueStatus, placement?: KanbanPlacement) => void;
}

export const ZiplineCollection = ({ issues, selected, onOpen, onCreate, onMove }: CollectionProps) => {
  const [tab, setTab] = useState("issues");
  const [layout, setLayout] = useState<"board" | "list">("board");
  const [filter, setFilter] = useState(emptyFilter);
  const [search, setSearch] = useState("");
  const [showOwner, setShowOwner] = useState(true);
  const [showPriority, setShowPriority] = useState(true);
  const fields = [
    {
      id: "stage",
      label: "Status",
      icon: CircleDot,
      options: stages.map((s) => ({ id: s.id, label: s.label, count: issues.filter((i) => i.stage === s.id).length })),
    },
    { id: "owner", label: "Assignee", icon: UserRound, options: filterOptions(issues.map((i) => i.owner)) },
    { id: "priority", label: "Priority", icon: Flag, options: filterOptions(issues.map((i) => i.priority)) },
    { id: "team", label: "Team", icon: Layers, options: filterOptions(issues.map((i) => i.team)) },
  ];
  const query = search.trim().toLowerCase();
  const items = issues.filter(
    (i) => matchesFilter(filter, i) && [i.id, i.title, i.owner, i.team].join(" ").toLowerCase().includes(query),
  );
  const onDashboard = tab === "dashboard";
  const issueTitle = layout === "list" ? "Release issues" : "Release board";
  const title = onDashboard ? "Release dashboard" : issueTitle;
  const emptyResults = (
    <EmptyState>
      <p>No matching issues</p>
      <Button
        data-variant="ghost"
        onClick={() => {
          setSearch("");
          setFilter(emptyFilter);
        }}
      >
        Clear search and filters
      </Button>
    </EmptyState>
  );
  return (
    <div className="zip-collection">
      <div className="zip-heading">
        <h1>{title}</h1>
        <Button onClick={onCreate}>
          <Plus size={14} />
          New issue
        </Button>
      </div>
      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (value) setTab(value);
        }}
      >
        <CollectionActionBar
          label="Issue actions"
          leading={
            <TabsList aria-label="Release views">
              <TabsTab value="issues">
                <CircleDot size={14} />
                Issues
              </TabsTab>
              <TabsTab value="dashboard">
                <ChartNoAxesColumn size={14} />
                Dashboard
              </TabsTab>
            </TabsList>
          }
          search={{
            label: "Find issue",
            value: search,
            onChange: setSearch,
            resultLabel: `${items.length} of ${issues.length}`,
          }}
          filter={{
            label: "Filter",
            count: filterCount(filter),
            panel: <FilterPicker fields={fields} filter={filter} onChange={setFilter} />,
          }}
          display={
            onDashboard
              ? undefined
              : {
                  label: "Display",
                  panel: (
                    <DisplaySection title="Issue display">
                      <DisplayChoice
                        label="Layout"
                        value={layout}
                        onChange={setLayout}
                        options={[
                          { value: "board", label: "Board", icon: Columns3 },
                          { value: "list", label: "List", icon: List },
                        ]}
                      />
                      <DisplaySwitch label="Show assignee" checked={showOwner} onChange={setShowOwner} />
                      <DisplaySwitch label="Show priority" checked={showPriority} onChange={setShowPriority} />
                    </DisplaySection>
                  ),
                }
          }
        />
        {filterCount(filter) > 0 && (
          <div className="zip-filters">
            <FilterChips fields={fields} filter={filter} onChange={setFilter} />
          </div>
        )}
        <TabsPanel value="issues">
          {items.length ? (
            <KanbanRenderer
              mode={layout}
              grouped
              stages={stages}
              items={items}
              selected={selected}
              showOwner={showOwner}
              showPriority={showPriority}
              onSelect={onOpen}
              onMove={onMove}
            />
          ) : (
            emptyResults
          )}
        </TabsPanel>
        <TabsPanel value="dashboard">
          {items.length ? <ZiplineDashboard issues={items} onOpen={onOpen} /> : emptyResults}
        </TabsPanel>
      </Tabs>
    </div>
  );
};
