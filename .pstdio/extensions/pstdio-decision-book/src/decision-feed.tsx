import { Button, HStack, IconButton, Stack, Tabs, Text } from "@chakra-ui/react";
import { EmptyState, Tooltip } from "@pstdio/ui";
import {
  type CollectionFilterProps,
  EMPTY_VIEW_FILTER,
  filterRowsByView,
  ViewBarPopover,
  type ViewFilterGroup,
} from "@pstdio/ui/collection-view";
import { Settings2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { Audit } from "./audit";
import { DecisionGroups } from "./decision-groups";
import { decisionId, domainOf, matches, titleOf } from "./decision-list";
import { decisionItem } from "./decision-row";
import { DecisionToolbar } from "./decision-toolbar";
import type { Decision, DecisionView } from "./decisions";

interface Props {
  view: DecisionView;
  rows: Decision[];
  feed: ReturnType<typeof useFeed>;
  select: (id: string) => void;
  tickets: Audit[];
  pick: (source: Audit) => void;
}
const canonicalStatus = (row: Decision) => (row.canonical?.status === "accepted" ? "Accepted" : "Proposed");
const stages = {
  canonical: "",
  discarded: "Discarded",
  proposed: "Ready for review",
  idea: "Draft",
  retired: "Retired",
  audited: "Reviewed",
  approved: "Approved",
  verified: "Verified",
  review: "Check evidence",
  rejected: "Rejected",
};
const rowStatus = (row: Decision) => (row.canonical ? canonicalStatus(row) : stages[row.stage]);
const activeStatuses = ["Approved", "Accepted", "Proposed", "Check evidence", "Verified"];
const visibleDecisions: ViewFilterGroup = {
  conjunction: "and",
  rules: [{ attributeId: "status", condition: "is-any-of", value: activeStatuses }],
};
const field = (id: string, label: string, values: string[]) => ({
  id,
  label,
  filterable: true,
  type: { kind: "enum" as const, options: [...new Set(values)].sort().map((value) => ({ value, label: value })) },
});
const defaults = (page: DecisionView) => (page === "Decisions" ? visibleDecisions : EMPTY_VIEW_FILTER);
export function useFeed(view: DecisionView) {
  const [mode, sort] = useState(view === "Decisions" ? "Hierarchy" : "Date");
  const [properties, display] = useState(["Status"]);
  const [filter, setFilter] = useState<ViewFilterGroup>(() => defaults(view));
  useLayoutEffect(() => {
    setFilter(defaults(view));
    sort(view === "Decisions" ? "Hierarchy" : "Date");
  }, [view]);
  return { mode, sort, properties, display, filter, setFilter, clear: () => setFilter(defaults(view)) };
}
function Display({ feed }: { feed: Props["feed"] }) {
  const { mode, sort, properties, display } = feed;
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
          <Text textStyle="label/S/medium">Properties</Text>
          <HStack gap="xs">
            {["Status", "Domain"].map((key) => (
              <Button
                variant={properties.includes(key) ? "subtle" : "ghost"}
                key={key}
                size="xs"
                aria-pressed={properties.includes(key)}
                onClick={() => display((prev) => (prev.includes(key) ? prev.filter((v) => v !== key) : [...prev, key]))}
              >
                {key}
              </Button>
            ))}
          </HStack>
        </Stack>
      </ViewBarPopover>
    </>
  );
}
function entries({ rows, tickets, view, feed }: Props, query: string) {
  const ideas = view === "Ideas";
  const decisions = rows.map((row) => {
    const draft = row.stage === "idea";
    let status = rowStatus(row);
    if (ideas && row.stage !== "discarded") status = draft ? "Draft" : "Ready for review";
    return { id: row.id, title: titleOf(row), row, attributes: { status, domain: domainOf(row), source: "Idea" } };
  });
  const audits = tickets.map((ticket, index) => ({
    id: `ticket-${index}`,
    title: ticket.title,
    ticket,
    attributes: { status: "Ready for review", domain: ticket.domain ?? "General", source: "Ticket" },
  }));
  const all = [...decisions, ...audits];
  const availableStatuses = view === "Decisions" ? activeStatuses : [];
  const fields: CollectionFilterProps["fields"] = [
    field(
      "status",
      "Status",
      all.map((e) => e.attributes.status).concat(ideas ? ["Draft", "Ready for review"] : availableStatuses),
    ),
    field(
      "domain",
      "Domain",
      all.map((e) => e.attributes.domain),
    ),
  ];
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
        ? matches(entry.row, query)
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
  const { mode, properties, filter, setFilter } = feed;
  const [query, search] = useState("");
  const { fields, list } = entries(props, query);
  const decisions = list.flatMap((entry) => ("row" in entry ? [entry.row] : []));
  const ideas = view === "Ideas";
  const display = view === "Decisions" ? <Display feed={feed} /> : null;
  const statusOf = (row: Decision) => (ideas && row.stage === "review" ? "Ready for review" : rowStatus(row));
  const domain = (row: Decision) => (properties.includes("Domain") ? domainOf(row) : undefined);
  const rowProps = (row: Decision) => ({
    label: decisionId(row, ideas || undefined),
    status: properties.includes("Status") ? statusOf(row) : undefined,
    title: titleOf(row),
    visual: !!row.proposal?.canvas,
    level: row.canonical?.level,
    conflict: row.stage === "proposed" && row.proposal?.conflict ? row.proposal.ref : undefined,
    domain: view === "Conflicts" ? row.proposal?.ref : domain(row),
    open: () => select(row.id),
  });
  const tickets = list.flatMap((entry) =>
    "ticket" in entry
      ? [
          decisionItem(entry.id, {
            label: entry.ticket.ticket,
            title: entry.title,
            status: "Ready for review",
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
          reveal={Boolean(query.trim()) || filter !== defaults(view)}
          render={(row) => decisionItem(row.id, rowProps(row))}
        />
      )}
    </Stack>
  );
}
