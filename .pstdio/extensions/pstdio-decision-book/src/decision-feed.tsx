import { Button, HStack, IconButton, Stack, Tabs, Text } from "@chakra-ui/react";
import { EmptyState, ScrollArea, Tooltip } from "@pstdio/ui";
import {
  type CollectionFilterProps,
  EMPTY_VIEW_FILTER,
  filterRowsByView,
  ViewBarPopover,
  type ViewFilterGroup,
} from "@pstdio/ui/collection-view";
import { Settings2 } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import type { Audit } from "./audit";
import { type AmendmentProps, BookAmendment } from "./book-amendment";
import { ConflictAlert } from "./decision-conflict";
import { DecisionGroups } from "./decision-groups";
import { bookGroups, decisionId, descriptionOf, domainOf, matches, titleOf } from "./decision-list";
import { DecisionRow, decisionItem } from "./decision-row";
import { DecisionToolbar } from "./decision-toolbar";
import type { Decision, DecisionView } from "./decisions";

export interface AmendmentReview {
  amendments?: AmendmentProps["amendment"][];
  onAmendment?: AmendmentProps["onAction"];
}
interface Props extends AmendmentReview {
  view: DecisionView;
  rows: Decision[];
  rules: AmendmentProps["rules"];
  feed: ReturnType<typeof useFeed>;
  onRule: (ref: string) => void;
  select: (id: string) => void;
  actions?: ReactNode;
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
function entries({ rows, tickets, view, feed, amendments }: Props, query: string) {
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
  const changes =
    view === "Conflicts"
      ? (amendments ?? [])
          .filter((item) => !item.appliedRevision)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map((amendment) => ({
            id: amendment.id,
            title: amendment.title,
            amendment,
            attributes: {
              status: amendment.issues.length ? "Reconciliation required" : "Proposed rule change",
              domain: "Rules",
              source: "Rule",
            },
          }))
      : [];
  const all = [...decisions, ...audits, ...changes];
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
        : JSON.stringify("ticket" in entry ? entry.ticket : entry.amendment)
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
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
  const { view, feed, select, actions, pick } = props;
  const { mode, properties, filter, setFilter } = feed;
  const [query, search] = useState("");
  const { fields, list } = entries(props, query);
  const decisions = list.flatMap((entry) => ("row" in entry ? [entry.row] : []));
  const ideas = view === "Ideas";
  const display = view === "Decisions" ? <Display feed={feed} /> : null;
  const statusOf = (row: Decision) => (ideas && row.stage === "review" ? "Ready for review" : rowStatus(row));
  const rowProps = (row: Decision) => ({
    label: decisionId(row, ideas || undefined),
    status: properties.includes("Status") ? statusOf(row) : undefined,
    title: titleOf(row),
    description: descriptionOf(row),
    visual: !!row.proposal?.canvas,
    level: row.canonical?.level,
    conflict: row.stage === "proposed" && row.proposal?.conflict ? row.proposal.ref : undefined,
    context: [
      properties.includes("Domain") && domainOf(row),
      row.canonical?.governing.length && `Under ${row.canonical.governing.join(", ")}`,
    ]
      .filter(Boolean)
      .join(" · "),
    open: () => select(row.id),
  });
  const tickets = list.flatMap((entry) =>
    "ticket" in entry
      ? [
          decisionItem(entry.id, {
            label: entry.ticket.ticket,
            title: entry.title,
            description: entry.ticket.choice,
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
        actions={actions}
        display={display}
        fields={fields}
        filter={filter}
        onFilterChange={setFilter}
        query={query}
        search={search}
        itemLabel={ideas ? "Idea" : "Decision"}
        optionsFor={(f) => (f.type.kind === "enum" && Array.isArray(f.type.options) ? f.type.options : [])}
      />
      {!list.length && <EmptyState size="sm" title={emptyLabel(view, rowsAvailable(props), query, filter)} />}
      {list.length > 0 && view !== "Conflicts" && (
        <DecisionGroups
          key={JSON.stringify([mode, query.trim(), filter])}
          mode={ideas ? undefined : mode}
          rows={decisions}
          tickets={tickets}
          reveal={Boolean(query.trim()) || filter !== defaults(view)}
          render={(row) => decisionItem(row.id, rowProps(row))}
        />
      )}
      {list.length > 0 && view === "Conflicts" && (
        <ScrollArea flex="1" minH="0" contentProps={{ w: "full", minW: "0" }}>
          <Stack gap="0" px="sm" py="xs">
            {list.map(
              (entry) =>
                "amendment" in entry &&
                props.onAmendment && (
                  <Stack key={entry.id} py="sm">
                    <BookAmendment
                      amendment={entry.amendment}
                      rules={props.rules}
                      onOpen={props.onRule}
                      onAction={props.onAmendment}
                    />
                  </Stack>
                ),
            )}
            {bookGroups(decisions, "Date").map((group) => (
              <details key={group.label} open>
                <summary>
                  {group.label} · {group.rows.length}
                </summary>
                {group.rows.map((row) => (
                  <Stack key={row.id} gap="xs" pb="sm">
                    <DecisionRow {...rowProps(row)} />
                    {row.proposal && (
                      <ConflictAlert proposal={row.proposal} onRule={props.onRule}>
                        <Button size="sm" variant="outline" alignSelf="start" onClick={() => select(row.id)}>
                          Resolve conflict
                        </Button>
                      </ConflictAlert>
                    )}
                  </Stack>
                ))}
              </details>
            ))}
          </Stack>
        </ScrollArea>
      )}
    </Stack>
  );
}
