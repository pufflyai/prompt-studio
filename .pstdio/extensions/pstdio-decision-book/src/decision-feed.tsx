import { Button, HStack, IconButton, Stack, Tabs, Text } from "@chakra-ui/react";
import { EmptyState, ScrollArea, Tooltip } from "@pstdio/ui";
import {
  type CollectionFilterProps,
  EMPTY_VIEW_FILTER,
  filterRowsByView,
  ViewBarPopover,
  type ViewFilterGroup,
} from "@pstdio/ui/collection-view";
import { CircleDashed, CircleDot, PanelsTopLeft, Settings2 } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import type { Audit } from "./audit";
import { ConflictAlert } from "./decision-conflict";
import { plainText } from "./decision-links";
import { bookGroups, decisionId, descriptionOf, domainOf, matches, newest, titleOf } from "./decision-list";
import { DecisionToolbar } from "./decision-toolbar";
import { type Decision, type DecisionView, isApproved } from "./decisions";

interface Props {
  view: DecisionView;
  rows: Decision[];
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
function BookRow({ row, select, properties }: { row: Decision; select: Props["select"]; properties: string[] }) {
  return (
    <Button
      w="full"
      size="sm"
      variant="ghost"
      justifyContent="start"
      onClick={() => select(row.id)}
      gap="sm"
      title={plainText(titleOf(row))}
    >
      <Text color="fg.muted" textStyle="label/S/regular">
        {decisionId(row)}
      </Text>
      <Text flex="1" truncate textAlign="left" textStyle="label/M/regular">
        {plainText(titleOf(row))}
      </Text>
      {properties.includes("Domain") && (
        <Text truncate maxW="24" textStyle="label/S/regular" color="fg.muted">
          {domainOf(row)}
        </Text>
      )}
      {properties.includes("Status") && (
        <Text color="fg.muted" textStyle="label/S/regular">
          {row.canonical ? canonicalStatus(row) : stages[row.stage]}
        </Text>
      )}
    </Button>
  );
}
interface IdeaProps {
  title: string;
  description?: string;
  label: string;
  status: string;
  open: () => void;
  visual?: boolean;
}
function IdeaRow({ title, description, label, status, open, visual }: IdeaProps) {
  const draft = status === "Draft";
  const Icon = draft ? CircleDashed : CircleDot;
  return (
    <Stack gap="0" borderBottomWidth="1px" borderColor="border.subtle" py="xs">
      <Button size="sm" variant="ghost" w="full" h="auto" py="sm" textAlign="left" whiteSpace="normal" onClick={open}>
        <Stack minW="0" w="full" gap="xs">
          <HStack gap="sm" flexWrap="wrap">
            <Text textStyle="label/S/regular" color="fg.muted">
              {label}
            </Text>
            <HStack gap="xs" color={draft ? "fg.muted" : "purple.fg"} textStyle="label/S/medium">
              <Icon size={13} />
              {status}
            </HStack>
            {visual && <PanelsTopLeft size={14} aria-label="Canvas preview" />}
          </HStack>
          <Text textStyle="label/M/medium" overflowWrap="anywhere">
            {plainText(title)}
          </Text>
          {description && (
            <Text lineClamp={2} textStyle="paragraph/S/regular" color="fg.muted" overflowWrap="anywhere">
              {plainText(description)}
            </Text>
          )}
        </Stack>
      </Button>
    </Stack>
  );
}
const visibleDecisions: ViewFilterGroup = {
  conjunction: "and",
  rules: [{ attributeId: "status", condition: "is-any-of", value: ["Approved", "Accepted", "Proposed"] }],
};
const field = (id: string, label: string, values: string[]) => ({
  id,
  label,
  filterable: true,
  type: { kind: "enum" as const, options: [...new Set(values)].sort().map((value) => ({ value, label: value })) },
});
const defaults = (page: DecisionView) => (page === "Decisions" ? visibleDecisions : EMPTY_VIEW_FILTER);
export function useFeed(view: DecisionView) {
  const [mode, sort] = useState("Date");
  const [properties, display] = useState(["Status"]);
  const [filter, setFilter] = useState<ViewFilterGroup>(() => defaults(view));
  useLayoutEffect(() => {
    setFilter(defaults(view));
    sort(view === "Decisions" ? "Domain" : "Date");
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
              {["Date", "Domain"].map((name) => (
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
    let status = isApproved(row) ? "Approved" : stages[row.stage];
    if (row.canonical) status = canonicalStatus(row);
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
  const fields: CollectionFilterProps["fields"] = [
    field(
      "status",
      "Status",
      all.map((e) => e.attributes.status).concat(ideas ? ["Draft", "Ready for review"] : ["Approved"]),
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
  if (query || available || (view === "Ideas" && filter.rules.length)) return "No matches";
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
      <ScrollArea flex="1" minH="0" contentProps={{ w: "full", minW: "0" }}>
        <Stack gap="0" px="sm" py="xs">
          {ideas &&
            decisions
              .sort(newest)
              .map((row) => (
                <IdeaRow
                  key={row.id}
                  label={decisionId(row, true)}
                  status={row.stage === "review" ? "Ready for review" : stages[row.stage]}
                  title={titleOf(row)}
                  description={descriptionOf(row)}
                  visual={!!row.proposal?.canvas}
                  open={() => select(row.id)}
                />
              ))}
          {ideas &&
            list.map(
              (entry) =>
                "ticket" in entry && (
                  <IdeaRow
                    key={entry.id}
                    label={entry.ticket.ticket}
                    title={entry.title}
                    description={entry.ticket.choice}
                    status="Ready for review"
                    open={() => pick(entry.ticket)}
                  />
                ),
            )}
          {!ideas &&
            bookGroups(decisions, mode).map((group) => (
              <Stack key={group.label} gap="0">
                <Text color="fg.muted" textStyle="label/S/medium" pt="md" pb="xs" px="sm">
                  {group.label}
                </Text>
                {group.rows.map((row) => (
                  <Stack key={row.id} gap="xs">
                    <BookRow row={row} select={select} properties={properties} />
                    {view === "Conflicts" && row.proposal && (
                      <ConflictAlert proposal={row.proposal} onRule={props.onRule}>
                        <Button size="sm" variant="outline" alignSelf="start" onClick={() => select(row.id)}>
                          Resolve conflict
                        </Button>
                      </ConflictAlert>
                    )}
                  </Stack>
                ))}
              </Stack>
            ))}
          {!list.length && <EmptyState size="sm" title={emptyLabel(view, rowsAvailable(props), query, filter)} />}
        </Stack>
      </ScrollArea>
    </Stack>
  );
}
