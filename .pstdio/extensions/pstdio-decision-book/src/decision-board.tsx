import { Button, Stack } from "@chakra-ui/react";
import { AlertMessage, EmptyState } from "@pstdio/ui";
import { useState } from "react";
import { type Audit, auditKey, type Verdict } from "./audit";
import { AuditVote } from "./audit-deck";
import { conflictsFor, type Report } from "./conflicts";
import { type DecisionActions, DecisionCard } from "./decision-card";
import { DecisionFeed, useFeed } from "./decision-feed";
import { cardKey, decisionId, decisionKind, newest } from "./decision-list";
import { DecisionShell } from "./decision-shell";
import { type Decision, type DecisionView, type Proposal, queue, views } from "./decisions";

interface BoardProps extends DecisionActions {
  items: Decision[];
  chapter?: number;
  demo?: boolean;
  revisit?: boolean;
  view?: DecisionView;
  record?: Decision;
  navigate?: (view: DecisionView, row?: Decision, reviewAmendment?: boolean, replace?: boolean) => void;
  initialAudit?: Audit[];
  reports?: Report[];
  capture: (idea: string, proposal?: Proposal, audit?: Verdict, description?: string) => Promise<Decision>;
}
function pending(batch: Audit[], items: Decision[]) {
  const seen = new Set(
    items.flatMap((item) => item.history.flatMap((e) => (e.type === "audit" ? [auditKey(e.source)] : []))),
  );
  return [...new Map(batch.map((a) => [auditKey(a), a])).values()].filter((a) => !seen.has(auditKey(a)));
}
function revisitOrder(a: Decision, b: Decision) {
  if (a.canonical && b.canonical) return a.id.localeCompare(b.id, "en", { numeric: true });
  if (a.canonical || b.canonical) return a.canonical ? 1 : -1;
  return newest(b, a);
}
function crumb(item?: Decision, ticket?: Audit) {
  if (item) return [{ title: decisionId(item) }];
  return ticket ? [{ title: ticket.ticket }] : [];
}
export function DecisionBoard(props: BoardProps) {
  const { items, record, revisit, busy } = props;
  const [localView, setView] = useState<DecisionView>("Ideas");
  const [focus, select] = useState("");
  const [ticket, pick] = useState<Audit>();
  const [error, warn] = useState("");
  const [skipped, skip] = useState<string[]>([]);
  const view = props.view ?? localView;
  const feed = useFeed();
  const conflicts = conflictsFor(items, props.reports);
  const rows = props.chapter
    ? items.filter((d) => d.canonical?.chapter === props.chapter)
    : queue(items, view, true, conflicts);
  const tickets = pending(props.initialAudit ?? [], items);
  const remaining = revisit ? rows.filter((row) => !skipped.includes(row.id)).sort(revisitOrder) : [];
  const item = revisit ? remaining[0] : (record ?? items.find((row) => row.id === focus));
  const open = (name: string) => {
    feed.setFilter({ conjunction: "and", rules: [] });
    setView(views.find((v) => v === name) ?? "Ideas");
    select("");
    pick(undefined);
    warn("");
  };
  const show = (row: Decision, replace = false, amendment = false) => {
    const target = decisionKind(row) === "idea" ? "Ideas" : "Decisions";
    if (props.navigate) return props.navigate(target, row, amendment, replace);
    open(target);
    select(row.id);
  };
  const next = () => {
    if (!item) return;
    if (revisit) return skip((prev) => [...prev, item.id]);
    const ideas = queue(items, "Ideas").sort(newest);
    const index = ideas.findIndex((r) => r.id === item.id);
    if (ideas.length > 1) return show(ideas[(index + 1) % ideas.length], true);
    if (props.navigate) props.navigate("Ideas");
    else open("Ideas");
  };
  const crumbs = crumb(item, ticket);
  return (
    <DecisionShell view={view} open={open} demo={props.demo} crumbs={crumbs}>
      {error && <AlertMessage status="error" title={error} onClose={() => warn("")} />}
      {ticket && (
        <AuditVote
          key={auditKey(ticket)}
          source={ticket}
          busy={busy}
          onRule={props.onRule}
          warn={warn}
          later={tickets.length > 1 ? () => pick(tickets[(tickets.indexOf(ticket) + 1) % tickets.length]) : undefined}
          record={async (verdict) => {
            const result = await props.capture(verdict.source.title, undefined, verdict);
            open("Ideas");
            return result;
          }}
        />
      )}
      {revisit && !item && (
        <Stack align="center" py="lg">
          <EmptyState size="sm" title="End of this round" />
          {!!skipped.length && (
            <Button size="sm" onClick={() => skip([])}>
              Start again
            </Button>
          )}
        </Stack>
      )}
      {item && (
        <DecisionCard
          key={cardKey(item)}
          {...props}
          item={item}
          conflicts={conflicts.get(item.id) ?? []}
          skip={revisit || item.stage === "idea" ? next : undefined}
          count={revisit ? remaining.length : undefined}
          review={(row) => show(row)}
          change={async (row, action) => {
            try {
              const saved = await props.change(row, action);
              if (revisit || !saved) return;
              if (action.type === "approve" || action.type === "reopen" || action.type === "restore")
                show(saved as Decision, true, action.type === "approve" && action.draftAmendment);
            } catch (e) {
              if (props.demo) warn(String(e));
            }
          }}
        />
      )}
      {!item && !ticket && !revisit && (
        <DecisionFeed
          key={view}
          view={view}
          feed={feed}
          tickets={view === "Ideas" ? tickets : []}
          pick={pick}
          conflicts={conflicts}
          rows={rows}
          select={(id) => show(rows.find((row) => row.id === id)!)}
        />
      )}
    </DecisionShell>
  );
}
