/** @jsxImportSource @emotion/react */
import { CollectionActionBar } from "@pstdio/ui-core/collection-action-bar";
import {
  Button,
  createTabsController,
  DisplayColumns,
  DisplaySection,
  DisplaySwitch,
  EditableViewTabs,
  emptyFilter,
  equalFilters,
  FilterChips,
  FilterPicker,
  type FilterState,
  filterCount,
  filterOptions,
  matchesFilter,
  moveColumn,
  TableDisplayPanel,
  Tabs,
  TabsPanel,
} from "@pstdio/ui-core/components";
import { BriefcaseBusiness, CircleDot, RotateCcw, Table2, UserRound } from "lucide-react";
import { useRef, useState } from "react";
import { row } from "../layout";
import { collectionCriteria, collectionSurface } from "./collection-layout";
import {
  EditableMembersTable,
  type Member,
  type MemberColumns,
  memberColumnIds,
  memberColumnLabels,
  memberStatus,
} from "./editable-members-table";

interface ViewSettings extends MemberColumns {
  filter: FilterState;
  sortByName: boolean;
}

interface SavedView {
  id: string;
  title: string;
  settings: ViewSettings;
}

const initialMembers: Member[] = [
  { id: "avery", name: "Avery Chen", role: "Designer", status: "Active" },
  { id: "sam", name: "Sam Rivera", role: "Engineer", status: "Active" },
  { id: "jordan", name: "Jordan Lee", role: "Researcher", status: "Away" },
];
const defaultSettings: ViewSettings = {
  columnOrder: [...memberColumnIds],
  showRole: true,
  showStatus: true,
  sortByName: false,
  filter: emptyFilter,
};
const columnIcons = { name: UserRound, role: BriefcaseBusiness, status: CircleDot };
const initialViews: SavedView[] = [
  { id: "all", title: "All", settings: defaultSettings },
  {
    id: "active",
    title: "Active",
    settings: { ...defaultSettings, filter: { match: "all", values: { status: ["Active"] } } },
  },
];

export const EditableViewsExample = () => {
  const [tabs] = useState(createTabsController);
  const [views, setViews] = useState(initialViews);
  const [activeId, setActiveId] = useState(initialViews[0].id);
  const [settings, setSettings] = useState<ViewSettings>(initialViews[0].settings);
  const [search, setSearch] = useState("");
  const [members, setMembers] = useState(initialMembers);
  const nextId = useRef(3);
  const active = views.find(({ id }) => id === activeId) ?? views[0];
  const dirty =
    !equalFilters(settings.filter, active.settings.filter) ||
    settings.columnOrder.some((id, index) => id !== active.settings.columnOrder[index]) ||
    settings.showRole !== active.settings.showRole ||
    settings.showStatus !== active.settings.showStatus ||
    settings.sortByName !== active.settings.sortByName;
  const query = search.trim().toLowerCase();
  const visible = members.filter(
    ({ name, role, status }) =>
      matchesFilter(settings.filter, { role, status }) &&
      [name, role, status].some((value) => value.toLowerCase().includes(query)),
  );
  if (settings.sortByName) visible.sort((first, second) => first.name.localeCompare(second.name));

  const activate = (view: SavedView) => {
    setActiveId(view.id);
    setSettings(view.settings);
  };
  const updateSettings = (patch: Partial<ViewSettings>) => setSettings((previous) => ({ ...previous, ...patch }));
  const fields = [
    {
      id: "status",
      label: "Status",
      icon: CircleDot,
      options: memberStatus.map((status) => ({
        id: status,
        label: status,
        count: members.filter((member) => member.status === status).length,
      })),
    },
    { id: "role", label: "Role", icon: BriefcaseBusiness, options: filterOptions(members.map(({ role }) => role)) },
  ];
  const add = (title: string, snapshot: ViewSettings) => {
    const view = { id: `view-${nextId.current++}`, title, settings: snapshot };
    setViews((previous) => [...previous, view]);
    activate(view);
  };

  return (
    <Tabs
      value={active.id}
      controller={tabs}
      activation="manual"
      onValueChange={(id) => {
        const next = views.find((view) => view.id === id);
        if (next && next.id !== active.id) activate(next);
      }}
    >
      <section css={collectionSurface} aria-label="Editable team views">
        <CollectionActionBar
          label="Team view actions"
          leading={
            <EditableViewTabs
              views={views.map((view) => ({
                ...view,
                icon: view.id === "active" ? <CircleDot aria-hidden="true" /> : <Table2 aria-hidden="true" />,
              }))}
              active={active}
              dirty={dirty}
              onAdd={() => add(`View ${nextId.current}`, settings)}
              onRename={(id, title) =>
                setViews((previous) => previous.map((view) => (view.id === id ? { ...view, title } : view)))
              }
              onDuplicate={(id) => {
                const view = views.find((entry) => entry.id === id);
                if (view) add(`${view.title} copy`, view.settings);
              }}
              onDelete={(id) => {
                if (views.length < 2) return;
                const index = views.findIndex((view) => view.id === id);
                if (index < 0) return;
                setViews((previous) => previous.filter((view) => view.id !== id));
                if (active.id === id) activate(views[index + 1] ?? views[index - 1]);
              }}
              onMove={(id, target, edge) => {
                setViews((previous) => {
                  const view = previous.find((entry) => entry.id === id);
                  if (!view || id === target) return previous;
                  const remaining = previous.filter((entry) => entry.id !== id);
                  const index = remaining.findIndex((entry) => entry.id === target);
                  if (index < 0) return previous;
                  remaining.splice(index + Number(edge === "after"), 0, view);
                  return remaining;
                });
              }}
            />
          }
          search={{
            label: "Search team members",
            value: search,
            onChange: setSearch,
            resultLabel: `${visible.length} of ${members.length}`,
          }}
          filter={{
            label: "Filter",
            count: filterCount(settings.filter),
            panel: (
              <FilterPicker
                fields={fields}
                filter={settings.filter}
                onChange={(filter) => updateSettings({ filter })}
              />
            ),
          }}
          display={{
            label: "Display settings",
            panel: (
              <TableDisplayPanel
                display={
                  <DisplaySection title="Table display">
                    <DisplaySwitch
                      label="Sort by name"
                      checked={settings.sortByName}
                      onChange={(sortByName) => updateSettings({ sortByName })}
                    />
                  </DisplaySection>
                }
                columns={
                  <DisplayColumns
                    columns={settings.columnOrder.map((id) => ({
                      id,
                      label: memberColumnLabels[id],
                      icon: columnIcons[id],
                      visible: { name: true, role: settings.showRole, status: settings.showStatus }[id],
                      fixed: id === "name",
                      onChange: (visible) => {
                        if (id === "role") updateSettings({ showRole: visible });
                        if (id === "status") updateSettings({ showStatus: visible });
                      },
                    }))}
                    onMove={(from, to, edge) => {
                      setSettings((current) => ({
                        ...current,
                        columnOrder: moveColumn(current.columnOrder, from, to, edge),
                      }));
                    }}
                  />
                }
              />
            ),
          }}
        />
        {(filterCount(settings.filter) > 0 || dirty) && (
          <div css={collectionCriteria}>
            <FilterChips
              fields={fields}
              filter={settings.filter}
              onChange={(filter) => {
                tabs.focus();
                updateSettings({ filter });
              }}
            />
            {dirty && (
              <div css={[row, { marginInlineStart: "auto" }]}>
                <Button
                  className="pstdio-action-compact"
                  onClick={() => {
                    tabs.focus();
                    setSettings(active.settings);
                  }}
                >
                  <RotateCcw aria-hidden="true" /> Reset
                </Button>
                <Button
                  data-variant="solid"
                  className="pstdio-action-compact"
                  onClick={() => {
                    tabs.focus();
                    setViews((previous) =>
                      previous.map((view) => (view.id === active.id ? { ...view, settings } : view)),
                    );
                  }}
                >
                  Save view
                </Button>
              </div>
            )}
          </div>
        )}
        {views.map(({ id }) => (
          <TabsPanel key={id} value={id} css={{ paddingBlockStart: 0 }}>
            {id === active.id && (
              <EditableMembersTable
                members={visible}
                columnOrder={settings.columnOrder}
                showRole={settings.showRole}
                showStatus={settings.showStatus}
                onColumnOrderChange={(columnOrder) => updateSettings({ columnOrder })}
                onEdit={(id, patch) =>
                  setMembers((previous) =>
                    previous.map((member) => (member.id === id ? { ...member, ...patch } : member)),
                  )
                }
              />
            )}
          </TabsPanel>
        ))}
      </section>
    </Tabs>
  );
};
