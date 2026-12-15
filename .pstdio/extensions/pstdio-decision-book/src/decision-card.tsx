import { Button, Dialog, HStack, Portal, Stack, Text } from "@chakra-ui/react";
import { AlertMessage, ScrollArea } from "@pstdio/ui";
import { MarkdownPreview } from "@pstdio/ui/rich-text";
import { ArrowUpRight, ClipboardCheck } from "lucide-react";
import { useState } from "react";
import { TabPreview } from "./adaptive-tabs";
import { BookAcceptance } from "./book-acceptance";
import { RuleIdTag } from "./book-resource-tag";
import type { BookClient } from "./client";
import type { Conflict } from "./conflicts";
import { Choices, competingIdeas, DecisionInfo, Section } from "./decision-details";
import { LinkedText } from "./decision-links";
import { auditOf, decisionId, descriptionOf, hasAmendment, titleOf } from "./decision-list";
import { References } from "./decision-rules";
import { type Change, currentAlternative, type Decision, pendingEvidence, tabCanvas } from "./decisions";
import type { Rule } from "./model";
import type { BookData } from "./read";
import { ReviewFooter } from "./review-footer";

export interface DecisionActions {
  snapshotKey?: string;
  statusTime?: BookClient["commands"]["status.time"];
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
  return item.canonical ? (
    <MarkdownPreview defaultState={text} isEditable={false} fullWidth />
  ) : (
    <Text textStyle="paragraph/M/regular">
      <LinkedText text={text} />
    </Text>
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

function Disagreements(props: Props) {
  const { item, conflicts, chat } = props;
  const { stage, proposal: p } = item;
  const correction =
    item.history[0]?.type === "audit" && item.history[0].verdict === "change" && !p
      ? item.history[0].feedback
      : undefined;
  const suggestion = stage === "idea" && p?.conflict;
  return (
    <>
      {correction && (
        <AlertMessage status="warning" title="Requested correction">
          {correction}
        </AlertMessage>
      )}
      {suggestion && (
        <AlertMessage status="warning" title={`Conflicts with ${p.ref}`}>
          “{p.conflict}”
        </AlertMessage>
      )}
      {conflicts.map(({ other, evidence, report }, index) => (
        <AlertMessage
          key={report ?? index}
          status="warning"
          title={other ? `Conflicts with ${decisionId(other)}` : "Implementation conflicts with this decision"}
        >
          {evidence}
        </AlertMessage>
      ))}
      {stage === "accepted" &&
        p?.conflict &&
        conflicts.some((c) => c.other?.id === p.ref) &&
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

  const [discard, confirm] = useState<"discard" | "discard-alternative">();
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
            {...(stage !== "discarded" && { discard: () => confirm("discard-alternative"), switchTo })}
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
      <ReviewFooter {...props} discard={() => confirm("discard")} busy={busy} preview={preview} check={check} />
      <Dialog.Root
        role="alertdialog"
        size="sm"
        scrollBehavior="inside"
        placement="center"
        open={!!discard}
        onOpenChange={({ open }) => {
          if (!open) confirm(undefined);
        }}
      >
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content overflowWrap="anywhere">
              <Dialog.Header>
                <Dialog.Title>
                  {discard === "discard-alternative" ? "Discard alternative" : `Discard ${decisionId(item)}`}?
                </Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Text fontWeight="medium" mb="sm">
                  {titleOf(item)}
                </Text>
                <Dialog.Description>
                  Add this removal to Pending changes? The entry stays unchanged until the request is applied.
                </Dialog.Description>
              </Dialog.Body>
              <Dialog.Footer>
                <Button size="sm" variant="outline" onClick={() => confirm(undefined)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => {
                    if (discard) void change(item, { type: discard });
                    confirm(undefined);
                  }}
                >
                  Add to pending changes
                </Button>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    </Stack>
  );
}
