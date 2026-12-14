import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { AlertMessage } from "@pstdio/ui";
import { MarkdownPreview } from "@pstdio/ui/rich-text";
import { ArrowUpRight, Check, ClipboardCheck, ShieldCheck, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { TabPreview } from "./adaptive-tabs";
import { AuditDetails } from "./audit-deck";

import { RuleIdTag } from "./book-resource-tag";
import { Confirm, isConfirmation } from "./decision-confirm";
import { ConflictAlert, hasAmendment, Resolve } from "./decision-conflict";
import { Choices, competingIdeas, DecisionInfo, type Panel, Section } from "./decision-details";
import type { AmendmentReview } from "./decision-feed";
import { DecisionForm, seedProposal } from "./decision-form";
import { LinkedText, PullRequests } from "./decision-links";
import { alternativeDraft, authorityOf, decisionId, descriptionOf, titleOf } from "./decision-list";
import { LinkedRules } from "./decision-rules";
import { type Change, currentAlternative, type Decision, type Proposal, tabCanvas } from "./decisions";
import { IdeaArchive } from "./idea-archive";
import type { Rule } from "./model";

export interface DecisionActions extends AmendmentReview {
  tools?: ReactNode;
  rules: Rule[];
  busy: boolean;
  onRule: (ref: string) => void;
  change: (item: Decision, action: Change) => Promise<unknown>;
  inspect: (item: Decision) => Promise<string>;
  suggest?: (item: Decision) => void;
}
export interface Props extends DecisionActions {
  item: Decision;
  items: Decision[];
  ideaId?: boolean;
  cancel: () => void;
  review: (row: Decision) => void;
  switchTo: (proposal: Proposal) => void;
  skip?: () => void;
}
const stages = {
  canonical: "",
  discarded: "Discarded",
  audited: "Audit",
  proposed: "Ready for review",
  approved: "Approved locally",
  idea: "Draft",
  review: "Review evidence",
  rejected: "Rejected",
  retired: "Retired",
  verified: "Verified",
};
const canonicalLabel = (item: Decision) =>
  `${item.canonical?.status === "accepted" ? "Accepted" : "Proposed"} · L${item.canonical?.level}`;
function Heading({ item, tools, vote, ideaId, busy, change }: Props & { vote: (positive: boolean) => void }) {
  const { proposal: p, stage } = item;
  const status = ideaId && stage === "review" ? "Ready for review" : stages[stage];
  const drag = useRef<number[]>([]);
  return (
    <Stack
      gap="sm"
      touchAction="pan-y"
      onPointerDown={(event) => {
        drag.current = [];
        if (event.pointerType === "mouse" || (event.target as HTMLElement).closest("a,button")) return;
        drag.current = [event.clientX, event.clientY];
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerUp={(event) => {
        const [x, y] = drag.current;
        const dx = event.clientX - x;
        if (event.pointerType !== "mouse" && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(event.clientY - y) * 2)
          vote(dx > 0);
      }}
    >
      <HStack flexWrap="wrap" color="fg.muted" gap="sm" textStyle="label/S/medium">
        {item.canonical ? <RuleIdTag reference={item.id} /> : <Text title={item.id}>{decisionId(item, ideaId)}</Text>}
        <HStack gap="xs">
          <ShieldCheck size={14} />
          <Text>{authorityOf(p)}</Text>
        </HStack>
        <Text>{item.canonical ? canonicalLabel(item) : status}</Text>
        <IdeaArchive item={item} busy={busy} change={change} />
        {tools}
      </HStack>
      <Text as="h2" textStyle="heading/M">
        <LinkedText text={titleOf(item)} />
      </Text>
      {p?.context && stage !== "idea" && (
        <Text textStyle="paragraph/M/regular" color="fg.muted" whiteSpace="pre-wrap">
          <LinkedText text={p.context} />
        </Text>
      )}
      {p && stage !== "idea" && <Statement item={item} />}
      {stage === "discarded" && !p && item.description && <Text>{item.description}</Text>}
      <PullRequests urls={p?.pullRequests} />
    </Stack>
  );
}
function Statement({ item }: { item: Decision }) {
  const text = descriptionOf(item) ?? "";
  const [expanded, set] = useState(false);
  const long = text.length > 550;
  const show = long && !expanded;
  const content = item.canonical ? (
    <MarkdownPreview defaultState={text} isEditable={false} fullWidth />
  ) : (
    <Text textStyle="paragraph/M/regular">
      <LinkedText text={text} />
    </Text>
  );
  return (
    <>
      {show ? (
        <Text textStyle="paragraph/M/regular" lineClamp={4}>
          <LinkedText text={text} />
        </Text>
      ) : (
        content
      )}
      {long && (
        <Button variant="ghost" size="xs" alignSelf="start" aria-expanded={expanded} onClick={() => set(!expanded)}>
          {expanded ? "Show less" : "Read more"}
        </Button>
      )}
    </>
  );
}
function Actions({
  item,
  busy,
  skip,
  suggest,
  toggle,
  vote,
}: Props & { toggle: (panel: Panel) => void; vote: (positive: boolean) => void }) {
  if (skip)
    return (
      <HStack gap="sm" flexWrap="wrap" borderTopWidth="1px" borderColor="border.subtle" pt="md">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => vote(false)}>
          <X />
          Retire…
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={skip}>
          Later
        </Button>
        <Button size="sm" ml="auto" disabled={busy} onClick={() => vote(true)}>
          <Check />
          Keep
        </Button>
      </HStack>
    );
  if (item.stage === "proposed" && item.proposal?.conflict) return <Resolve busy={busy} vote={vote} />;
  const review = item.stage === "review";
  const voting = review || item.stage === "proposed";
  const live = item.stage === "verified" || item.stage === "approved";
  if (!voting && !live) return null;
  return (
    <HStack gap="sm" flexWrap="wrap" justify="end" borderTopWidth="1px" borderColor="border.subtle" pt="md">
      {(review || live) && item.proposal?.canvas && (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => toggle("Reopen")}>
          Reopen for design review…
        </Button>
      )}
      {voting && (
        <HStack>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => vote(false)}>
            <X />
            {review ? "Request fix" : "Reject"}
          </Button>
          <Button size="sm" variant="solid" colorPalette="purple" disabled={busy} onClick={() => vote(true)}>
            <Check />
            {review ? "Verify" : "Approve"}
          </Button>
        </HStack>
      )}
      {live && (
        <HStack flexWrap="wrap">
          <Button size="sm" variant="ghost" colorPalette="red" onClick={() => toggle("Retire")}>
            Retire…
          </Button>
          {item.proposal?.conflict && !hasAmendment(item) && suggest && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => suggest(item)}>
              Draft rule amendment
            </Button>
          )}
        </HStack>
      )}
    </HStack>
  );
}
const canVote = (stage: Decision["stage"]) => stage === "proposed" || stage === "review";
export function DecisionCard(props: Props) {
  const { item, change, busy, onRule, rules } = props;
  const { stage, proposal: p, history } = item;

  const [panel, show] = useState<Panel>("");
  const [feedback, note] = useState("");
  const set = (next: Panel) => {
    note(next === "Correct" && stage === "proposed" && p?.conflict ? `Keep ${p.ref} unchanged.` : "");
    show(next);
  };
  const { vote, check, error, warn, preview, checking } = usePreview(props, set);
  if (panel === "Reopen")
    return (
      <Stack gap="md">
        <Text>
          Reopen {decisionId(item)} as an idea? This withdraws local approval and preserves the review history.
        </Text>
        <HStack>
          <Button size="sm" variant="ghost" onClick={() => set("")}>
            Cancel
          </Button>
          <Button size="sm" disabled={busy} onClick={() => change(item, { type: "reopen" })}>
            Reopen as idea
          </Button>
        </HStack>
      </Stack>
    );
  if (panel === "Switch")
    return (
      <Stack gap="md">
        <Text textStyle="heading/S">New proposal from alternative</Text>
        <DecisionForm
          onRule={onRule}
          item={{ ...item, proposal: alternativeDraft(seedProposal(item)) }}
          rules={rules}
          busy={busy}
          onCancel={() => set("")}
          onPropose={props.switchTo}
        />
      </Stack>
    );
  const toggle = (next: Panel) => set(next === panel ? "" : next);
  const discard = () => change(item, { type: "discard-alternative" });
  const audit = history[0]?.type === "audit" ? history[0] : null;
  const submit = [...history].reverse().find((e) => e.type === "submit" || e.type === "reopen");
  const decide = () => {
    return change(item, reviewAction(item, panel, feedback, preview));
  };
  if (audit && stage === "audited")
    return (
      <Stack gap="lg">
        <AuditDetails
          source={{ ...audit.source, alternative: currentAlternative(item) }}
          discard={discard}
          busy={busy}
          onRule={onRule}
          switchTo={() => set("Switch")}
        />
        <Text>
          Verdict {audit.verdict} {audit.feedback}
        </Text>
        <DecisionInfo {...props} />
      </Stack>
    );
  const conflict = stage === "proposed" && p?.conflict;
  const archived = stage === "discarded";
  const controls = isConfirmation(panel) ? (
    <Confirm
      item={item}
      panel={panel}
      busy={busy || checking}
      feedback={feedback}
      set={set}
      note={note}
      decide={decide}
    />
  ) : (
    <Actions {...props} busy={busy || checking} vote={vote} toggle={toggle} />
  );
  return (
    <Stack gap="lg" minW="0" overflowWrap="anywhere">
      <Heading {...props} busy={busy || checking} vote={vote} />
      {conflict && (
        <ConflictAlert proposal={p} onRule={onRule}>
          {controls}
        </ConflictAlert>
      )}
      {stage === "idea" ? (
        <DecisionForm
          onRule={onRule}
          rules={rules}
          item={item}
          busy={busy}
          onCancel={props.cancel}
          onPropose={(proposal) => change(item, { type: "propose", proposal })}
        />
      ) : (
        <>
          {p?.canvas && <Design path={p.canvas} open={() => check()} />}
          {error && <AlertMessage status="error" title={error} onClose={() => warn("")} />}
          {p && (
            <Choices
              competing={competingIdeas(props)}
              review={props.review}
              rationale={p.rationale}
              alternative={p.alternative}
              busy={busy}
              {...(!archived && { discard, switchTo: () => toggle("Switch") })}
            />
          )}
          {submit?.type === "submit" && (
            <Section icon={ClipboardCheck} label={`Evidence ${submit.revision}`}>
              <Text whiteSpace="pre-wrap">{submit.evidence}</Text>
            </Section>
          )}
        </>
      )}
      {!conflict && controls}
      <DecisionInfo {...props} />
      {p && stage !== "idea" && <LinkedRules proposal={p} onRule={onRule} rules={rules} canonical={!!item.canonical} />}
    </Stack>
  );
}
function Design({ path, open }: { path: string; open: () => void }) {
  if (path === tabCanvas) return <TabPreview open={open} />;
  return (
    <Button size="sm" variant="outline" alignSelf="start" onClick={open}>
      Open Canvas
      <ArrowUpRight />
    </Button>
  );
}

function reviewAction(item: Decision, panel: Panel, feedback: string, preview: string): Change {
  if (panel === "Correct") return { type: item.stage === "review" ? "fix" : "reject", feedback };
  if (panel === "Retire") return { type: "retire", feedback };
  if (item.stage === "review") return { type: "verify", feedback, preview: preview || undefined };
  return {
    type: "approve",
    feedback,
    preview: preview || undefined,
    replace: Boolean(item.proposal?.conflict),
    draftAmendment: Boolean(item.proposal?.conflict),
  };
}

function usePreview({ item, inspect, busy, skip, change }: Props, set: (name: Panel) => void) {
  const { stage, proposal: p } = item;
  const [preview, seen] = useState("");
  const [error, warn] = useState("");
  const [checking, wait] = useState(false);
  // The inline example can come from a different checkout. Only a linked Canvas open pins a revision.
  const check = async (confirm = false) => {
    wait(true);
    warn("");
    try {
      seen("");
      const hash = await inspect(item);
      if (stage === "review" && item.preview && item.preview !== hash) {
        warn("The Canvas has changed since approval. Reopen this decision to review the new design.");
        return;
      }
      seen(hash);
      if (confirm) set("Approve");
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  };
  const vote = (positive: boolean) => {
    if (busy || checking) return;
    if (skip) {
      if (positive) void change(item, { type: "keep" });
      else set("Retire");
      return;
    }
    if (!canVote(stage)) return;
    if (!positive) return set("Correct");
    if (p?.canvas && !preview) return void check(true);
    set("Approve");
  };
  return { vote, check, error, warn, preview, checking };
}
