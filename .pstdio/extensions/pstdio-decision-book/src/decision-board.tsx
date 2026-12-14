import { Button, Stack, Text } from "@chakra-ui/react";
import { AlertMessage, type BreadcrumbItem, EmptyState } from "@pstdio/ui";
import { useRef, useState } from "react";
import { type Audit, auditKey, type Verdict } from "./audit";
import { AuditVote } from "./audit-deck";
import { type DecisionActions, DecisionCard } from "./decision-card";
import { type AmendmentReview, DecisionFeed, useFeed } from "./decision-feed";
import { cardKey, decisionId, newest } from "./decision-list";
import { DecisionShell } from "./decision-shell";
import { type Change, type Decision, type DecisionView, type Proposal, queue, tabProposal, views } from "./decisions";
import { IdeaActions } from "./idea-actions";

interface BoardProps extends DecisionActions, AmendmentReview {
  items: Decision[];
  demo?: boolean;
  view?: DecisionView;
  record?: Decision;
  navigate?: (view: DecisionView, row?: Decision) => void;
  reviewAmendment?: () => void;
  initialAudit?: Audit[];
  capture: (idea: string, proposal?: Proposal, audit?: Verdict, description?: string) => Promise<Decision>;
}
function showExample({ items, rules }: BoardProps) {
  return (
    !items.some((row) => row.history.some((event) => event.proposal?.canvas === tabProposal.canvas)) &&
    rules.some((r) => r.ref === tabProposal.ref && r.statement.includes(tabProposal.conflict))
  );
}
function useNavigation(props: BoardProps) {
  const [localView, setView] = useState<DecisionView>("Ideas");
  const view = props.view ?? localView;
  const feed = useFeed(view);
  const [draft, write] = useState({ title: "", details: "" });
  const [result, notify] = useState<{ title: string; id: string; amendment?: boolean; discarded?: boolean }>();
  const generation = useRef(0);
  const [ticket, setTicket] = useState<Audit>();
  const [focus, setFocus] = useState("");
  const [deck, updateDeck] = useState<string[]>();
  const pick = (source?: Audit) => {
    generation.current++;
    setTicket(source);
  };
  const select = (id: string) => {
    generation.current++;
    if (props.navigate)
      props.navigate(
        view,
        props.items.find((row) => row.id === id),
      );
    else setFocus(id);
  };
  const setDeck = (ids?: string[]) => {
    generation.current++;
    updateDeck(ids);
  };
  const approved = queue(props.items, "Decisions")
    .filter((row) => !row.canonical)
    .sort(newest)
    .reverse();
  const remaining = deck?.flatMap((id) => approved.filter((row) => row.id === id));
  const rows = queue(props.items, view, true);
  const item = remaining ? remaining[0] : (props.record ?? rows.find((row) => row.id === focus));
  const open = (name: string, id = "") => {
    notify(undefined);
    generation.current++;
    setTicket(undefined);
    const target = views.find((v) => v === name) ?? "Ideas";
    if (props.navigate)
      props.navigate(
        target,
        props.items.find((row) => row.id === id),
      );
    setView(target);
    setFocus(id);
    updateDeck(undefined);
  };
  const revisit = () => setDeck(approved.map((row) => row.id));
  const next = () => setDeck(remaining?.slice(1).map((row) => row.id));
  const crumbs: BreadcrumbItem[] = [];
  if (remaining) crumbs.push({ title: "Revisit", onClick: revisit });
  if (item) crumbs.push({ title: view === "Ideas" && !remaining ? decisionId(item, true) : decisionId(item) });
  if (ticket) crumbs.push({ title: ticket.ticket });
  function routeChange(action: Change, saved: unknown) {
    if (!props.navigate || !saved) return false;
    if (action.type === "approve" && action.draftAmendment) props.reviewAmendment?.();
    else if (["approve", "reject", "reopen", "propose"].includes(action.type)) props.navigate(view, saved as Decision);
    return true;
  }
  function afterChange(row: Decision, action: Change) {
    if (["propose", "restore"].includes(action.type)) {
      feed.clear();
      open("Ideas", row.id);
    } else if (action.type === "discard") {
      open("Ideas");
      notify({ title: `${decisionId(row, true)} discarded`, id: row.id, discarded: true });
    } else if (remaining) next();
    else if (["retire", "reject", "approve"].includes(action.type)) {
      open(view);
      if (row.proposal?.conflict && action.type === "reject")
        notify({ title: `Kept ${row.proposal.ref}. Proposal closed.`, id: row.id });
      if (action.type === "approve" && action.draftAmendment)
        notify({
          title: `Proposal approved. Change to ${row.proposal?.ref} drafted for review.`,
          id: row.id,
          amendment: true,
        });
    }
  }
  const move: DecisionActions["change"] = async (row, action) => {
    try {
      const start = generation.current;
      const saved = await props.change(row, action);
      if (generation.current !== start) return;
      if (!remaining && routeChange(action, saved)) return;
      afterChange(row, action);
    } catch {
      return;
    }
  };
  const create = async (title: string, details?: string, proposal?: Proposal) => {
    try {
      const start = generation.current;
      const entry = await props.capture(title, proposal, undefined, details);
      if (!proposal) write((current) => (current === draft ? { title: "", details: "" } : current));
      if (start !== generation.current) return;
      if (props.navigate) props.navigate("Ideas", entry);
      else open("Ideas", entry.id);
    } catch {
      return;
    }
  };
  return {
    result,
    feed,
    notify,
    generation,
    ticket,
    pick,
    draft,
    write,
    view,
    open,
    select,
    remaining,
    next,
    item,
    crumbs,
    revisit,
    create,
    move,
    rows,
    approved,
  };
}
function pending(batch: Audit[], items: Decision[]) {
  const seen = new Set(
    items.flatMap((item) => item.history.flatMap((e) => (e.type === "audit" ? [auditKey(e.source)] : []))),
  );
  return [...new Map(batch.map((a) => [auditKey(a), a])).values()].filter((a) => !seen.has(auditKey(a)));
}
export function DecisionBoard(props: BoardProps) {
  const [error, warn] = useState("");
  const tickets = pending(props.initialAudit ?? [], props.items);

  const nav = useNavigation(props);
  const { view, open, select, remaining, next, item, crumbs, revisit, create, move, rows, approved } = nav;
  const { busy, capture } = props;
  const { feed } = nav;
  return (
    <DecisionShell view={view} open={open} demo={props.demo} crumbs={crumbs}>
      {!crumbs.length && <DecisionResult props={props} nav={nav} />}
      {error && <AlertMessage status="error" title={error} onClose={() => warn("")} />}
      {nav.ticket && (
        <AuditVote
          key={auditKey(nav.ticket)}
          source={nav.ticket}
          busy={busy}
          onRule={props.onRule}
          warn={warn}
          later={
            tickets.length > 1
              ? () => nav.pick(tickets[(tickets.indexOf(nav.ticket!) + 1) % tickets.length])
              : undefined
          }
          record={async (verdict) => {
            const start = nav.generation.current;
            const result = await capture(verdict.source.title, undefined, verdict);
            if (start === nav.generation.current) open("Ideas");
            return result;
          }}
        />
      )}
      {remaining && item && (
        <Text textStyle="label/S/regular" color="fg.muted">
          {remaining.length} remaining
        </Text>
      )}
      {remaining && !item && (
        <Stack align="center">
          <EmptyState size="sm" title="End of this round" />
          <Button size="sm" onClick={() => open("Ideas")}>
            Back to Ideas
          </Button>
        </Stack>
      )}
      {item && (
        <DecisionCard
          key={cardKey(item)}
          {...props}
          item={item}
          ideaId={view === "Ideas" && !remaining ? true : undefined}
          cancel={() => open(view)}
          change={move}
          skip={remaining ? next : undefined}
          switchTo={(p) => create(p.question, undefined, p)}
        />
      )}
      {!item && !remaining && !nav.ticket && (
        <DecisionFeed
          key={view}
          feed={feed}
          amendments={props.amendments}
          onAmendment={props.onAmendment}
          tickets={view === "Ideas" ? tickets : []}
          pick={nav.pick}
          actions={
            view === "Ideas" && (
              <IdeaActions
                busy={busy}
                draft={nav.draft}
                write={nav.write}
                submit={create}
                hasDecisions={!!approved.length}
                revisit={revisit}
                example={showExample(props) ? () => create(tabProposal.question, undefined, tabProposal) : undefined}
              />
            )
          }
          onRule={props.onRule}
          rows={rows}
          rules={props.rules}
          view={view}
          select={select}
        />
      )}
    </DecisionShell>
  );
}

function DecisionResult({ props, nav }: { props: BoardProps; nav: ReturnType<typeof useNavigation> }) {
  const { result, move, open } = nav;
  if (!result) return null;
  const review = result.amendment && props.reviewAmendment;
  const discarded = result.discarded && props.items.find((row) => row.id === result.id);
  return (
    <AlertMessage status="success" title={result.title} onClose={() => nav.notify(undefined)}>
      {discarded ? (
        <Button
          size="sm"
          variant="outline"
          disabled={props.busy || discarded.stage !== "discarded"}
          onClick={() => move(discarded, { type: "restore" })}
        >
          Undo
        </Button>
      ) : (
        <Button size="sm" variant="outline" onClick={review || (() => open("Decisions", result.id))}>
          {review ? "Review amendment" : "View decision"}
        </Button>
      )}
    </AlertMessage>
  );
}
