import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { Activity } from "@pstdio/ui";
import { MarkdownPreview } from "@pstdio/ui/rich-text";
import { ArrowRightLeft, GitBranch, History, type LucideIcon, Scale } from "lucide-react";
import type { ReactNode } from "react";
import type { Props } from "./decision-card";
import { LinkedText } from "./decision-links";
import { decisionId } from "./decision-list";
import type { Decision } from "./decisions";
import { destructive } from "./destructive";
import { type HistoryEntry, newestFirst, reviewHistory, ruleHistory } from "./history";

export function Section({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <Stack gap="xs" as="section">
      <HStack gap="sm" textStyle="label/M/medium">
        <Icon size={16} aria-hidden />
        <Text as="h3">{label}</Text>
      </HStack>
      <Stack gap="sm" pl="lg" color="fg.muted" textStyle="paragraph/M/regular">
        {children}
      </Stack>
    </Stack>
  );
}
export const competingIdeas = ({ item, items }: Pick<Props, "item" | "items">) =>
  item.canonical
    ? items.filter((row) => row.stage === "idea" && row.proposal?.conflict && row.proposal.ref === item.id)
    : [];
interface Options {
  competing?: Decision[];

  rationale?: string;
  alternative?: string;
  switchTo?: () => void;
  discard?: () => void;
  busy?: boolean;
}
export function Choices({ rationale, alternative, switchTo, discard, busy, competing = [] }: Options) {
  const reasons = competing.flatMap((row) =>
    row.proposal?.rationale ? [`${decisionId(row)} · ${row.proposal.rationale}`] : [],
  );
  const tradeoffs = [rationale, ...reasons].filter((text) => text?.trim()).join("\n\n");
  const other = alternative?.trim();
  return (
    <>
      {tradeoffs && (
        <Section icon={Scale} label="Tradeoffs">
          <Text whiteSpace="pre-wrap">
            <LinkedText text={tradeoffs} />
          </Text>
        </Section>
      )}
      {(other || competing.length > 0) && (
        <Section icon={GitBranch} label="Alternatives">
          {other && (
            <Text whiteSpace="pre-wrap">
              <LinkedText text={other} />
            </Text>
          )}
          {other && (
            <HStack flexWrap="wrap">
              {switchTo && (
                <Button alignSelf="start" variant="outline" size="sm" disabled={busy} onClick={switchTo}>
                  <ArrowRightLeft />
                  Switch to this idea
                </Button>
              )}
              {discard && (
                <Button size="sm" {...destructive} disabled={busy} onClick={discard}>
                  Discard alternative
                </Button>
              )}
            </HStack>
          )}
          {competing.map((row) => (
            <Stack key={row.id} gap="xs">
              <Text>
                <LinkedText text={row.proposal!.choice} />
              </Text>
            </Stack>
          ))}
        </Section>
      )}
    </>
  );
}
const labels = {
  propose: "Proposed",
  "discard-alternative": "Alternative discarded",
  discard: "Discarded",
  restore: "Restored",
  approve: "Accepted",
  keep: "Kept",
  group: "Group changed",
  retire: "Retired",
  reject: "Rejected",
  verify: "Verified",
  reopen: "Reopened",
  submit: "Evidence added",
  audit: "Reviewed",
  fix: "Changes requested",
};
function EventTime({ at }: { at?: string | null }) {
  if (!at || !Number.isFinite(Date.parse(at))) return null;
  return (
    <Text asChild color="fg.muted" textStyle="paragraph/S/regular">
      <time dateTime={at}>{new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" })}</time>
    </Text>
  );
}
interface Entry extends HistoryEntry {
  event?: Decision["history"][number];
  earlier?: boolean;
}
function itemHistory(item: Decision): Entry[] {
  const latest = item.history.map((event) => event.type).lastIndexOf("propose");
  const entries = item.history.map<Entry>((event, index) => {
    const amended = event.type === "approve" && event.draftAmendment;
    const text = amended ? "Accepted and changed the rule" : labels[event.type];
    return { key: String(index), text, at: event.at, detail: event.feedback, event, earlier: index !== latest };
  });
  const captured = item.createdAt ? [{ key: "captured", text: "Idea captured", at: item.createdAt }] : [];
  return [...entries.reverse(), ...captured];
}
export function DecisionInfo({ item, amendments, reviews }: Pick<Props, "item" | "amendments" | "reviews">) {
  const entries: Entry[] = item.canonical
    ? ruleHistory(item, amendments, reviews)
    : newestFirst([...itemHistory(item), ...reviewHistory(item.id, reviews)]);
  return (
    <Activity.Root>
      <Activity.Header title="History" />
      <Activity.Feed>
        <Activity.Timeline>
          {entries.map(({ key, text, at, detail, event, earlier }) => (
            <Activity.Event key={key} icon={<History size={12} />}>
              <Stack gap="xs" textStyle="paragraph/S/regular">
                <HStack flexWrap="wrap">
                  <Text>{text}</Text>
                  <EventTime at={at} />
                </HStack>
                {event && <PastDecision event={event} earlier={!!earlier} />}
                {detail && <MarkdownPreview defaultState={detail} isEditable={false} fullWidth />}
              </Stack>
            </Activity.Event>
          ))}
        </Activity.Timeline>
      </Activity.Feed>
    </Activity.Root>
  );
}
function PastDecision({ event, earlier }: { event: Decision["history"][number]; earlier: boolean }) {
  if (event.type === "group") {
    return <Text>{event.group}</Text>;
  }
  if (event.type === "propose" && earlier)
    return (
      <Text>
        <LinkedText text={event.proposal.choice} /> {event.proposal.rationale} {event.proposal.alternative}
      </Text>
    );
  if (event.type === "audit")
    return (
      <Text>
        {event.verdict} {event.source.choice}
      </Text>
    );
  if (event.type === "submit")
    return (
      <Text>
        {event.revision} {event.evidence}
      </Text>
    );
  return null;
}
