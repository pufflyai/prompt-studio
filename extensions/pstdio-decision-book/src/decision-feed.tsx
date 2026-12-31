import { Button, IconButton, Stack, Text } from "@chakra-ui/react";
import { EmptyState, Tooltip } from "@pstdio/ui";
import {
  type CollectionFilterProps,
  CollectionBarSlotsContext,
  CollectionViewBar,
  filterRowsByView,
  ViewBarPopover,
  type ViewFilterGroup,
  withTitleField,
} from "@pstdio/ui/collection-view";
import { ChevronsDownUp, ChevronsUpDown, Settings2 } from "lucide-react";
import { useRef, useState } from "react";
import type { Audit } from "./audit";
import type { Conflict } from "./conflicts";
import { DecisionGroups } from "./decision-groups";
import {
  createdAt,
  dateFor,
  dayLabel,
  decisionGroups,
  decisionId,
  displayFields,
  domainOf,
  expandedGroups,
  lastActivity,
  listLayout,
  matches,
  titleOf,
} from "./decision-list";
import { decisionItem } from "./decision-row";
import { DecisionToolbar } from "./decision-toolbar";
import type { Decision, DecisionView } from "./decisions";
import { DisplayMenu } from "./display-menu";
import { activeIdeaFilter, ideaDates, ideaDefaults, IdeaDisplay, ideaOptions, useBookView } from "./idea-display";
import { referenceLabel, type Rule } from "./model";

interface Props {
  rules: Rule[];
  view: DecisionView;
  chapter?: number;
  rows: Decision[];
  workspaceId: string;
  conflicts: Map<string, Conflict[]>;
  select: (id: string) => void;
  tickets: Audit[];
  pick: (source: Audit) => void;
}
const field = (id: string, label: string, values: string[]) => ({
  id,
  label,
  filterable: true,
  type: { kind: "enum" as const, options: [...new Set(values)].sort().map((value) => ({ value, label: value })) },
});
function Display({ feed }: { feed: ListProps["feed"] }) {
  const { showDomain } = feed;
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, show] = useState(false);
  return (
    <>
      <Tooltip content="Display">
        <IconButton
          ref={anchor}
          size="2xs"
          variant="ghost"
          aria-label="Display settings"
          aria-expanded={open}
          onClick={() => show(!open)}
        >
          <Settings2 />
        </IconButton>
      </Tooltip>
      <ViewBarPopover anchorRef={anchor} open={open} onOpenChange={show} placement="bottom-end" width="64">
        <Stack gap="sm" p="sm">
          {feed.view === "Ideas" ? (
            <IdeaDisplay feed={feed} />
          ) : (
            <>
              <DisplayMenu label="Group by" options={decisionGroups} value={feed.mode} select={(mode) => feed.setSettings({ mode })} />
              <Button
                size="xs"
                justifyContent="flex-start"
                variant={showDomain ? "subtle" : "ghost"}
                aria-pressed={showDomain}
                onClick={() => feed.setSettings({ showDomain: !showDomain })}
              >
                Show domain
              </Button>
            </>
          )}
        </Stack>
      </ViewBarPopover>
    </>
  );
}
function ToggleGroups({ expanded, toggle }: { expanded: boolean; toggle: () => void }) {
  const label = expanded ? "Collapse all" : "Expand all";
  return (
    <Tooltip content={label}>
      <IconButton size="2xs" variant="ghost" aria-label={label} onClick={toggle}>
        {expanded ? <ChevronsDownUp /> : <ChevronsUpDown />}
      </IconButton>
    </Tooltip>
  );
}
function entries({ rows, tickets, view, feed, conflicts }: ListProps, query: string) {
  const ideas = view === "Ideas";
  const decisions = rows.map((row) => ({
    id: row.id,
    title: titleOf(row),
    row,
    attributes: {
      status: row.stage === "discarded" ? "Discarded" : "Active",
      domain: domainOf(row),
      category: displayFields(row).category,
      source: "Idea",
      createdAt: createdAt(row),
      activity: lastActivity(row),
    },
  }));
  const audits = tickets.map((ticket, index) => ({
    id: `ticket-${index}`,
    title: ticket.title,
    ticket,
    attributes: { status: "Active", domain: ticket.domain ?? "General", category: "Unassigned", source: "Ticket" },
  }));
  const all = [...decisions, ...audits];
  const fields: CollectionFilterProps["fields"] = [
    field("category", "Category", all.map((e) => e.attributes.category)),
    field(
      "domain",
      "Domain",
      all.map((e) => e.attributes.domain),
    ),
  ];
  if (ideas && rows.some((r) => r.stage === "discarded"))
    fields.push(field("status", "Status", ["Active", "Discarded"]));
  if (ideas && tickets.length) fields.push(field("source", "Source", ["Idea", "Ticket"]));
  if (ideas) {
    fields.push(...ideaDates);
  }
  const filters = ideas ? withTitleField(fields) : fields;
  const { filter, unavailable } = activeIdeaFilter(feed.filter, filters);
  const rules = [...filter.rules, ...(filter.groups ?? []).flatMap((group) => group.rules)];
  const showDiscarded = rules.some(
    (rule) =>
      "attributeId" in rule &&
      rule.attributeId === "status" &&
      Array.isArray(rule.value) &&
      rule.value.includes("Discarded"),
  );
  const results = all
    .filter((entry) => showDiscarded || entry.attributes.status !== "Discarded")
    .filter((entry) =>
      "row" in entry
        ? matches(entry.row, query) ||
          (view === "Conflicts" &&
            JSON.stringify(
              conflicts.get(entry.id)?.map((c) => [c.evidence, c.other ? decisionId(c.other) : "Implementation"]) ?? [],
            )
              .toLowerCase()
              .includes(query.trim().toLowerCase()))
        : JSON.stringify(entry.ticket).toLowerCase().includes(query.trim().toLowerCase()),
    );
  return { fields: filters, all, unavailable, list: filterRowsByView(results, filter, filters) };
}
function rowsAvailable({ rows, tickets }: ListProps) {
  return tickets.length || rows.some((row) => row.stage !== "discarded");
}
function emptyLabel(view: DecisionView, available: number | boolean, query: string, filter: ViewFilterGroup) {
  if (query || available || (view !== "Decisions" && filter.rules.length)) return "No matches";
  if (view === "Conflicts") return "No conflicts";
  return view === "Ideas" ? "No ideas yet" : "No decisions yet";
}
interface ListProps extends Props {
  feed: ReturnType<typeof useBookView>;
}
export function DecisionFeed(props: Props) {
  const feed = useBookView(props.workspaceId, props.view);
  return <List {...props} feed={feed} />;
}
function List(props: ListProps) {
  const { view, feed, select, pick } = props;
  const { mode, showDomain, filter, setFilter } = feed;
  const [query, search] = useState("");
  const { fields, all, unavailable, list } = entries(props, query);
  const decisions = list.flatMap((entry) => ("row" in entry ? [entry.row] : []));
  const ideas = view === "Ideas" ? feed : undefined;
  const order = ideas?.sorts[0];
  const layout = listLayout(decisions, view === "Conflicts" ? "None" : mode, order);
  const fullHierarchy = view === "Decisions" && mode === "Hierarchy" && !props.chapter;
  const filtered = query.trim() || filter.rules.length || filter.groups?.length;
  const { groups } = layout;
  const scope = JSON.stringify([mode, order, query.trim(), filter]);
  // Searches reveal matching rows without overwriting the saved folds.
  const [searchFolds, setSearchFolds] = useState<{ scope: string; changes: Record<string, boolean> }>();
  const folded = new Set(feed.collapsed?.[mode]);
  const changes = expandedGroups(groups);
  for (const id of Object.keys(changes)) {
    changes[id] = query.trim() ? searchFolds?.scope !== scope || searchFolds.changes[id] !== false : !folded.has(id);
  }

  const toggle = (next: Record<string, boolean>) => {
    if (query.trim()) {
      setSearchFolds({ scope, changes: next });
      return;
    }

    for (const [id, expanded] of Object.entries(next)) {
      if (expanded) {
        folded.delete(id);
      } else {
        folded.add(id);
      }
    }
    feed.setSettings({ collapsed: { ...feed.collapsed, [mode]: [...folded] } });
  };
  const isExpanded = Object.values(changes).some(Boolean);
  const display =
    view !== "Conflicts" ? (
      <>
        {groups.length > 0 && (
          <ToggleGroups
            expanded={isExpanded}
            toggle={() => toggle(expandedGroups(groups, !isExpanded))}
          />
        )}
        <Display feed={feed} />
      </>
    ) : null;
  const rowProps = (row: Decision) => {
    const issues = props.conflicts.get(row.id);
    const type = issues?.map((issue) => (issue.other ? decisionId(issue.other) : "Implementation")).join(", ");
    const domain = showDomain ? domainOf(row) : undefined;
    const at = dateFor(order)(row);
    const conflict = ideas && row.stage === "idea" && row.proposal?.conflict
      ? referenceLabel(props.rules, row.proposal.ref)
      : undefined;
    return {
      label: decisionId(row),
      category: displayFields(row).category,
      title: titleOf(row),
      visual: !!row.proposal?.canvas,
      conflict: view === "Conflicts" ? type : conflict,
      domain: view === "Conflicts" ? type : domain,
      date: ideas?.showDate && at ? dayLabel(at) : undefined,
      open: () => select(row.id),
    };
  };
  const tickets = list.flatMap((entry) =>
    "ticket" in entry
      ? [
          decisionItem(entry.id, {
            label: entry.ticket.ticket,
            title: entry.title,
            conflict: entry.ticket.assessment === "conflict" ? referenceLabel(props.rules, entry.ticket.ref) : undefined,
            open: () => pick(entry.ticket),
          }),
        ]
      : [],
  );
  return (
    <Stack w="full" minH="0" flex="1" gap="0">
      {view === "Ideas" ? (
        <CollectionBarSlotsContext.Provider value={{ views: null }}>
          <CollectionViewBar
            storageKey={feed.storageKey}
            initialState={ideaDefaults}
            itemLabel="Idea"
            views={[]}
            fields={fields}
            optionsFor={(field) => ideaOptions(field, all)}
            search={query}
            onSearchChange={search}
            displayControl={display}
          />
        </CollectionBarSlotsContext.Provider>
      ) : (
        <DecisionToolbar
          display={display}
          fields={fields}
          filter={filter}
          onFilterChange={setFilter}
          query={query}
          search={search}
          itemLabel={view.slice(0, -1)}
          optionsFor={(f) => (f.type.kind === "enum" && Array.isArray(f.type.options) ? f.type.options : [])}
        />
      )}
      {unavailable.length > 0 && (
        <Text textStyle="label/S/regular" color="fg.warning" px="sm" py="xs">
          Ignoring filters with unavailable values ({unavailable.join(", ")}).
        </Text>
      )}
      {!list.length && <EmptyState size="sm" title={emptyLabel(view, rowsAvailable(props), query, filter)} />}
      {list.length > 0 && (
        <DecisionGroups
          key={scope}
          showEmpty={fullHierarchy && !filtered}
          layout={layout}
          changes={changes}
          onChange={toggle}
          tickets={tickets}
          render={(row) => decisionItem(row.id, rowProps(row))}
        />
      )}
    </Stack>
  );
}
