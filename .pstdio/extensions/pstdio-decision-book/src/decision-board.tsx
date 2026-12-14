import { Button, Stack, Text } from "@chakra-ui/react";
import { AlertMessage, type BreadcrumbItem, EmptyState } from "@pstdio/ui";
import { useRef, useState } from "react";
import { type Audit, auditKey, type Verdict } from "./audit";
import { AuditVote } from "./audit-deck";
import { type DecisionActions, DecisionCard } from "./decision-card";
import { DecisionFeed, useFeed } from "./decision-feed";
import { cardKey, decisionId, decisionKind, newest } from "./decision-list";
import { DecisionShell } from "./decision-shell";
import { type Change, type Decision, type DecisionView, type Proposal, queue, views } from "./decisions";

interface BoardProps extends DecisionActions {
  items: Decision[];
  demo?: boolean;
  revisit?: boolean;
  view?: DecisionView;
  record?: Decision;
  navigate?: (view: DecisionView, row?: Decision, reviewAmendment?: boolean) => void;
  initialAudit?: Audit[];
  capture: (idea: string, proposal?: Proposal, audit?: Verdict, description?: string) => Promise<Decision>;
}
function useNavigation(props: BoardProps) {
  const [localView, setView] = useState<DecisionView>("Ideas");
  const view = props.view ?? localView;
  const feed = useFeed(view);
  const [result, notify] = useState<{ title: string; id: string; discarded?: boolean }>();
  const generation = useRef(0);
  const [ticket, setTicket] = useState<Audit>();
  const [focus, setFocus] = useState("");
  const round = () => {
    const rows = queue(props.items, "Decisions");
    const local = rows
      .filter((row) => !row.canonical)
      .sort(newest)
      .reverse();
    const accepted = rows
      .filter((row) => row.canonical?.status === "accepted")
      .sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true }));
    return [...local, ...accepted].map((row) => row.id);
  };
  const [deck, updateDeck] = useState<string[] | undefined>(() => (props.revisit ? round() : undefined));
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
  const available = new Map(deck ? queue(props.items, "Decisions").map((row) => [row.id, row]) : []);
  const remaining = deck?.filter((id) => available.has(id));
  const rows = queue(props.items, view, true);
  const item = remaining ? available.get(remaining[0]) : (props.record ?? rows.find((row) => row.id === focus));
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
    if (!props.revisit) updateDeck(undefined);
  };
  const revisit = () => setDeck(round());
  const next = () => setDeck(remaining?.slice(1));
  const crumbs: BreadcrumbItem[] = [];
  if (remaining) crumbs.push({ title: "Revisit", onClick: revisit });
  if (item) crumbs.push({ title: view === "Ideas" && !remaining ? decisionId(item, true) : decisionId(item) });
  if (ticket) crumbs.push({ title: ticket.ticket });
  function routeChange(action: Change, saved: unknown) {
    if (!props.navigate || !saved) return false;
    if (["approve", "reject", "reopen", "propose"].includes(action.type))
      props.navigate(view, saved as Decision, action.type === "approve" && action.draftAmendment);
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
        });
    }
  }
  const move: DecisionActions["change"] = async (row, action) => {
    try {
      const start = generation.current;
      const saved = await props.change(row, action);
      if (generation.current !== start) return;
      if (action.type === "discard-alternative" || (!remaining && routeChange(action, saved))) return;
      afterChange(row, action);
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
    view,
    open,
    select,
    remaining,
    next,
    item,
    crumbs,
    revisit,
    move,
    rows,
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
  const { view, open, select, remaining, next, item, crumbs, move, rows } = nav;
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
          <Button size="sm" onClick={nav.revisit}>
            Start again
          </Button>
        </Stack>
      )}
      {item && (
        <DecisionCard
          key={cardKey(item)}
          {...props}
          item={item}
          ideaId={view === "Ideas" && !remaining ? true : undefined}
          change={move}
          skip={remaining ? next : undefined}
          review={(row) => open(decisionKind(row) === "idea" ? "Ideas" : "Decisions", row.id)}
        />
      )}
      {!item && !remaining && !nav.ticket && (
        <DecisionFeed
          key={view}
          feed={feed}
          tickets={view === "Ideas" ? tickets : []}
          pick={nav.pick}
          rows={rows}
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
        <Button size="sm" variant="outline" onClick={() => open("Decisions", result.id)}>
          View decision
        </Button>
      )}
    </AlertMessage>
  );
}
