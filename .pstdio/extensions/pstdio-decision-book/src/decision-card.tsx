import { Button, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { AlertMessage, ScrollArea, Tooltip } from "@pstdio/ui";
import { MarkdownPreview } from "@pstdio/ui/rich-text";
import { ArrowUpRight, Check, ClipboardCheck, MessageCircle, SkipForward, Trash2 } from "lucide-react";
import { useState } from "react";
import { TabPreview } from "./adaptive-tabs";
import { BookAcceptance } from "./book-acceptance";
import { RuleIdTag } from "./book-resource-tag";
import type { Conflict } from "./conflicts";
import { Choices, competingIdeas, DecisionInfo, Section } from "./decision-details";
import { LinkedText } from "./decision-links";
import { auditOf, decisionId, descriptionOf, hasAmendment, titleOf } from "./decision-list";
import { References } from "./decision-rules";
import { type Change, currentAlternative, type Decision, pendingEvidence, tabCanvas } from "./decisions";
import type { Rule } from "./model";
import type { BookData } from "./read";

export interface DecisionActions {
  amendments?: BookData["amendments"];
  glossary?: (term: string) => void;
  chat?: (item: Decision, text: string) => void;
  rules: Rule[];
  busy: boolean;
  onRule: (ref: string) => void;
  change: (item: Decision, action: Change) => Promise<unknown>;
  inspect: (item: Decision) => Promise<string>;
}
export interface Props extends DecisionActions {
  item: Decision;
  items: Decision[];
  count?: number;
  conflicts: Conflict[];
  review: (row: Decision) => void;
  skip?: () => void;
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
function Design({ path, open }: { path: string; open: () => void }) {
  if (path === tabCanvas) return <TabPreview open={open} />;
  return (
    <Button size="sm" variant="outline" alignSelf="start" onClick={open}>
      Open Canvas
      <ArrowUpRight />
    </Button>
  );
}

function ReviewFooter(props: Props & { preview: string; check: () => Promise<boolean> }) {
  const { item, skip, chat, change, busy, preview, check, count } = props;
  const [confirm, set] = useState<"accept" | "verify" | "reopen" | "discard">();
  const idea = item.stage === "idea";
  const evidence = pendingEvidence(item);
  const p = item.proposal;
  const accept = async () => {
    if (item.canonical) return chat?.(item, "Propose accepting this idea by changing its rule status to accepted.");
    if (p?.canvas && !preview && !(await check())) return;
    if (p?.canvas || p?.conflict) set(idea ? "accept" : "verify");
    else await change(item, { type: idea ? "approve" : "verify" });
  };
  const submit = () => {
    if (confirm === "discard" || confirm === "reopen") return change(item, { type: confirm });
    if (confirm === "verify") return change(item, { type: "verify", preview });
    return change(item, {
      type: "approve",
      preview: preview || undefined,
      replace: !!p?.conflict,
      draftAmendment: !!p?.conflict,
    });
  };
  const discard = () => {
    if (item.canonical)
      return chat?.(
        item,
        "Propose discarding this entry. Stage a removal with incoming reference updates and leave the working book unchanged.",
      );
    set("discard");
  };
  const labels = {
    accept: "Confirm acceptance",
    verify: "Confirm verification",
    reopen: "Reopen as idea",
    discard: "Discard",
  };
  const messages = {
    accept: p?.conflict
      ? "Accept this idea and draft the rule change for review?"
      : "Accept this idea after reviewing its Canvas?",
    verify: "Does the implementation match the reviewed design?",
    reopen: "Withdraw acceptance and keep the review history?",
    discard: "Discard this entry and retain its history?",
  };
  const archived = item.stage === "discarded";
  return (
    <HStack
      as="footer"
      flexShrink={0}
      borderTopWidth="1px"
      borderColor="border.subtle"
      px="md"
      py="sm"
      gap="xs"
      flexWrap="wrap"
    >
      {confirm ? (
        <>
          <Text flex="1" minW="32" textStyle="paragraph/S/regular">
            {messages[confirm]}
          </Text>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => set(undefined)}>
            Cancel
          </Button>
          <Button size="sm" disabled={busy} onClick={submit}>
            {labels[confirm]}
          </Button>
        </>
      ) : (
        <>
          {archived ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => change(item, { type: "restore" })}>
              Restore
            </Button>
          ) : (
            <Button size="sm" variant="ghost" colorPalette="red" disabled={busy} onClick={discard}>
              <Trash2 />
              Discard
            </Button>
          )}
          {count !== undefined && (
            <Text textStyle="label/S/regular" color="fg.muted">
              {count} remaining
            </Text>
          )}
          <HStack ml="auto" flexWrap="wrap" gap="xs">
            {skip && (
              <Button size="sm" variant="ghost" onClick={skip} disabled={busy}>
                <SkipForward />
                Skip
              </Button>
            )}
            {chat && (
              <Tooltip content="Discuss in chat">
                <IconButton
                  aria-label="Discuss in chat"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => chat(item, "Help me revisit this entry.")}
                >
                  <MessageCircle />
                </IconButton>
              </Tooltip>
            )}
            {!archived && count === undefined && (
              <>
                {!idea && p?.canvas && (
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => set("reopen")}>
                    Reopen for design review
                  </Button>
                )}
                {evidence && chat && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      chat(
                        item,
                        "Review the implementation evidence. Record any mismatch with a fix event and describe the correction.",
                      )
                    }
                  >
                    Request fix
                  </Button>
                )}
                {(idea || evidence) && (
                  <Button size="sm" disabled={busy} onClick={accept}>
                    <Check />
                    {idea ? "Accept" : "Verify"}
                  </Button>
                )}
              </>
            )}
          </HStack>
        </>
      )}
    </HStack>
  );
}

function Disagreements(props: Props) {
  const { item, conflicts, chat } = props;
  const { stage, proposal: p } = item;
  const suggestion = stage === "idea" && p?.conflict;
  return (
    <>
      {" "}
      {suggestion && (
        <AlertMessage status="warning" title={`Conflicts with ${p.ref}`}>
          “{p.conflict}”
        </AlertMessage>
      )}
      {conflicts.map(({ other, evidence, report }, index) => (
        <AlertMessage
          key={report ?? index}
          status="warning"
          title={
            other
              ? `Conflicts with ${decisionId(props.items.find((row) => row.id === other)!)}`
              : "Implementation conflicts with this decision"
          }
        >
          {evidence}
        </AlertMessage>
      ))}
      {stage === "accepted" &&
        p?.conflict &&
        conflicts.some((c) => c.other === p.ref) &&
        !hasAmendment(item, props.amendments ?? []) &&
        chat && (
          <Button
            size="sm"
            alignSelf="start"
            variant="outline"
            onClick={() => chat(item, "Draft a rule amendment for this decision.")}
          >
            Draft rule amendment
          </Button>
        )}
    </>
  );
}
export function DecisionCard(props: Props) {
  const { item, chat, change, rules } = props;
  const { proposal: p, stage } = item;
  const [checking, wait] = useState(false);
  const [preview, seen] = useState("");
  const [error, warn] = useState("");
  const busy = props.busy || checking;
  const audit = auditOf(item);
  const rule = item.canonical && rules.find((r) => r.ref === item.id);
  const evidence = pendingEvidence(item);
  const check = async () => {
    wait(true);
    warn("");
    seen("");
    try {
      const hash = await props.inspect(item);
      if (evidence && item.preview && hash !== item.preview)
        throw new Error("The Canvas changed. Reopen this decision for design review.");
      seen(hash);
      return true;
    } catch (e) {
      warn(String(e));
      return false;
    } finally {
      wait(false);
    }
  };

  const discard = chat
    ? () => chat(item, "Discard the alternative and retain the current choice.")
    : () => change(item, { type: "discard-alternative" });
  const switchTo = chat
    ? () =>
        chat(
          item,
          "Propose the alternative as a new idea. Keep the current choice as its alternative and require a fresh review.",
        )
    : undefined;
  return (
    <Stack flex="1" minH="0" gap="0">
      <ScrollArea flex="1" minH="0" contentProps={{ w: "full", minW: "0" }}>
        <Stack gap="lg" minW="0" px="md" py="lg" w="full" maxW="4xl" mx="auto" overflowWrap="anywhere">
          <Stack gap="sm">
            <HStack textStyle="label/S/medium" color="fg.muted">
              {item.canonical ? <RuleIdTag reference={item.id} /> : <Text>{decisionId(item)}</Text>}
              {stage === "discarded" && <Text>Discarded</Text>}
            </HStack>
            <Text as="h2" textStyle="heading/M">
              <LinkedText text={titleOf(item)} />
            </Text>
            {(p?.context || audit?.context) && (
              <Text textStyle="paragraph/M/regular" color="fg.muted" whiteSpace="pre-wrap">
                <LinkedText text={p?.context || audit?.context || ""} />
              </Text>
            )}
            {descriptionOf(item) && <Statement item={item} />}
          </Stack>
          <Disagreements {...props} />
          {p?.canvas && <Design path={p.canvas} open={check} />}
          <Choices
            competing={competingIdeas(props)}
            rationale={p?.rationale ?? audit?.rationale}
            alternative={currentAlternative(item)}
            busy={busy}
            {...(stage !== "discarded" && { discard, switchTo })}
          />
          {rule && <BookAcceptance conditions={rule.acceptance} />}
          {(evidence || audit) && (
            <Section icon={ClipboardCheck} label="Evidence">
              <Text>
                {evidence?.revision ?? audit?.ticket} · {evidence?.evidence ?? audit?.evidence}
              </Text>
            </Section>
          )}
          <References {...props} />
          <DecisionInfo {...props} />
        </Stack>
      </ScrollArea>
      {error && <AlertMessage status="error" title={error} onClose={() => warn("")} />}
      <ReviewFooter {...props} busy={busy} preview={preview} check={check} />
    </Stack>
  );
}
