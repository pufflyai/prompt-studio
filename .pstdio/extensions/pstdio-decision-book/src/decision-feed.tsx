import { Button, IconButton, Stack, Tabs, Text } from "@chakra-ui/react";
import { EmptyState, Tooltip } from "@pstdio/ui";
import {
  type CollectionFilterProps,
  EMPTY_VIEW_FILTER,
  filterRowsByView,
  ViewBarPopover,
  type ViewFilterGroup,
} from "@pstdio/ui/collection-view";
import { Settings2 } from "lucide-react";
import { useRef, useState } from "react";
import type { Audit } from "./audit";
import type { Conflict } from "./conflicts";
import { DecisionGroups } from "./decision-groups";
import { decisionId, domainOf, matches, titleOf } from "./decision-list";
import { decisionItem } from "./decision-row";
import { DecisionToolbar } from "./decision-toolbar";
import type { Decision, DecisionView } from "./decisions";

interface Props {
  view: DecisionView;
  rows: Decision[];
  conflicts: Map<string, Conflict[]>;
  feed: ReturnType<typeof useFeed>;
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
export function useFeed() {
  const [mode, sort] = useState("Hierarchy");
  const [showDomain, display] = useState(false);
  const [filter, setFilter] = useState<ViewFilterGroup>(EMPTY_VIEW_FILTER);
  return { mode, sort, showDomain, display, filter, setFilter };
}
function Display({ feed }: { feed: Props["feed"] }) {
  const { mode, sort, showDomain, display } = feed;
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
          <Text textStyle="label/S/medium">Group by</Text>
          <Tabs.Root size="md" value={mode} onValueChange={(e) => sort(e.value)}>
            <Tabs.List aria-label="Group by">
              {["Hierarchy", "Domain", "Date"].map((name) => (
                <Tabs.Trigger key={name} value={name}>
                  {name}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
          </Tabs.Root>
          <Button
            size="xs"
            variant={showDomain ? "subtle" : "ghost"}
            aria-pressed={showDomain}
            onClick={() => display(!showDomain)}
          >
            Show domain
          </Button>
        </Stack>
      </ViewBarPopover>
    </>
  );
}
function entries({ rows, tickets, view, feed, conflicts }: Props, query: string) {
  const ideas = view === "Ideas";
  const decisions = rows.map((row) => ({
    id: row.id,
    title: titleOf(row),
    row,
    attributes: { status: row.stage === "discarded" ? "Discarded" : "Active", domain: domainOf(row), source: "Idea" },
  }));
  const audits = tickets.map((ticket, index) => ({
    id: `ticket-${index}`,
    title: ticket.title,
    ticket,
    attributes: { status: "Active", domain: ticket.domain ?? "General", source: "Ticket" },
  }));
  const all = [...decisions, ...audits];
  const fields: CollectionFilterProps["fields"] = [
    field(
      "domain",
      "Domain",
      all.map((e) => e.attributes.domain),
    ),
  ];
  if (ideas && rows.some((r) => r.stage === "discarded"))
    fields.push(field("status", "Status", ["Active", "Discarded"]));
  if (ideas && tickets.length) fields.push(field("source", "Source", ["Idea", "Ticket"]));
  const showDiscarded = feed.filter.rules.some(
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
  return { fields, list: filterRowsByView(results, feed.filter, fields) };
}
function rowsAvailable({ rows, tickets }: Props) {
  return tickets.length || rows.some((row) => row.stage !== "discarded");
}
function emptyLabel(view: DecisionView, available: number | boolean, query: string, filter: ViewFilterGroup) {
  if (query || available || (view !== "Decisions" && filter.rules.length)) return "No matches";
  if (view === "Conflicts") return "No conflicts";
  return view === "Ideas" ? "No ideas yet" : "No decisions yet";
}
export function DecisionFeed(props: Props) {
  const { view, feed, select, pick } = props;
  const { mode, showDomain, filter, setFilter } = feed;
  const [query, search] = useState("");
  const { fields, list } = entries(props, query);
  const decisions = list.flatMap((entry) => ("row" in entry ? [entry.row] : []));
  const ideas = view === "Ideas";
  const display = view === "Decisions" ? <Display feed={feed} /> : null;
  const rowProps = (row: Decision) => {
    const issues = props.conflicts.get(row.id);
    const type = issues?.map((issue) => (issue.other ? decisionId(issue.other) : "Implementation")).join(", ");
    const domain = showDomain || (ideas && row.canonical) ? domainOf(row) : undefined;
    const conflict = ideas && row.stage === "idea" && row.proposal?.conflict ? row.proposal.ref : undefined;
    return {
      label: decisionId(row),
      title: titleOf(row),
      visual: !!row.proposal?.canvas,
      conflict: view === "Conflicts" ? type : conflict,
      domain: view === "Conflicts" ? type : domain,
      open: () => select(row.id),
    };
  };
  const tickets = list.flatMap((entry) =>
    "ticket" in entry
      ? [
          decisionItem(entry.id, {
            label: entry.ticket.ticket,
            title: entry.title,
            conflict: entry.ticket.assessment === "conflict" ? entry.ticket.ref : undefined,
            open: () => pick(entry.ticket),
          }),
        ]
      : [],
  );
  return (
    <Stack w="full" minH="0" flex="1" gap="0">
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
      {!list.length && <EmptyState size="sm" title={emptyLabel(view, rowsAvailable(props), query, filter)} />}
      {list.length > 0 && (
        <DecisionGroups
          key={JSON.stringify([mode, query.trim(), filter])}
          mode={view === "Decisions" ? mode : undefined}
          rows={decisions}
          tickets={tickets}
          reveal={Boolean(query.trim()) || filter.rules.length > 0}
          render={(row) => decisionItem(row.id, rowProps(row))}
        />
      )}
    </Stack>
  );
}
