import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { Activity } from "@pstdio/ui";
import { ArrowRightLeft, GitBranch, History, type LucideIcon, Scale } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { Props } from "./decision-card";
import { LinkedText } from "./decision-links";
import { amendmentEvents, decisionId } from "./decision-list";
import type { Decision } from "./decisions";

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
  return (
    <>
      <Section icon={Scale} label="Tradeoffs">
        <Text whiteSpace="pre-wrap">
          <LinkedText text={[rationale, ...reasons].filter(Boolean).join("\n\n") || "No tradeoffs recorded."} />
        </Text>
      </Section>

      <Section icon={GitBranch} label="Alternatives">
        {!alternative && !competing.length && <Text>No alternatives recorded.</Text>}
        {alternative && (
          <Text whiteSpace="pre-wrap">
            <LinkedText text={alternative} />
          </Text>
        )}
        {alternative && (
          <HStack flexWrap="wrap">
            {switchTo && (
              <Button alignSelf="start" variant="outline" size="sm" disabled={busy} onClick={switchTo}>
                <ArrowRightLeft />
                Switch to this idea
              </Button>
            )}
            {discard && (
              <Button size="sm" variant="destructive" disabled={busy} onClick={discard}>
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
  retire: "Retired",
  reject: "Rejected",
  verify: "Verified",
  reopen: "Reopened",
  submit: "Evidence added",
  audit: "Reviewed",
  fix: "Changes requested",
  priority: "Priority changed",
};
function EventTime({ at }: { at?: string | null }) {
  if (!at || !Number.isFinite(Date.parse(at))) return null;
  return (
    <Text asChild color="fg.muted" textStyle="paragraph/S/regular">
      <time dateTime={at}>{new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" })}</time>
    </Text>
  );
}
function RuleEvent({ item, statusTime }: Pick<Props, "item" | "statusTime">) {
  const { workspaceId, id: reference, canonical } = item;
  const status = canonical!.status;
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setAt(null);
    void statusTime?.({ workspaceId, reference, status })
      .then((result) => {
        if (active) setAt(result.at);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [workspaceId, reference, status, statusTime]);
  return (
    <Activity.Event icon={<History size={12} />}>
      <Text>
        {status === "accepted" ? "Accepted" : "Proposed"} in {canonical!.group} · {reference}
      </Text>
      {at && (
        <HStack gap="xs" flexWrap="wrap" color="fg.muted" textStyle="paragraph/S/regular">
          <Text>Recorded in Git</Text>
          <EventTime at={at} />
        </HStack>
      )}
    </Activity.Event>
  );
}
export function DecisionInfo({ item, amendments, statusTime, snapshotKey }: Props) {
  const events = item.history
    .map((event, index) => ({ event, index }))
    .filter(({ event }) => event.type !== "priority")
    .reverse();
  const latest = events.find(({ event }) => event.type === "propose")?.index;
  return (
    <Activity.Root>
      <Activity.Header title="History" />
      <Activity.Feed>
        <Activity.Timeline>
          {item.canonical &&
            amendments
              ?.filter((a) => a.operations.some((op) => (op.before ?? op.after)?.ref === item.id))
              .flatMap((a) =>
                amendmentEvents(a).map(({ label, at }) => (
                  <Activity.Event key={`${a.id}:${label}`} icon={<History size={12} />}>
                    <Text>
                      {label} · {a.title}
                    </Text>
                    <EventTime at={at} />
                    {label === "Proposed" && <Text>{a.reason}</Text>}
                  </Activity.Event>
                )),
              )}
          {item.canonical && <RuleEvent key={snapshotKey} item={item} statusTime={statusTime} />}
          {events.map(({ event, index }) => (
            <Activity.Event key={index} icon={<History size={12} />}>
              <Stack gap="xs" textStyle="paragraph/S/regular">
                <HStack flexWrap="wrap">
                  <Text>
                    {event.type === "approve" && event.draftAmendment
                      ? "Accepted and drafted a rule change"
                      : labels[event.type]}
                  </Text>
                  <EventTime at={event.at} />
                </HStack>
                <PastDecision event={event} earlier={index !== latest} />
                {event.feedback && <Text>{event.feedback}</Text>}
              </Stack>
            </Activity.Event>
          ))}
          {item.createdAt && (
            <Activity.Event icon={<History size={12} />}>
              <Text>Idea captured</Text>
              <EventTime at={item.createdAt} />
            </Activity.Event>
          )}
        </Activity.Timeline>
      </Activity.Feed>
    </Activity.Root>
  );
}
function PastDecision({ event, earlier }: { event: Decision["history"][number]; earlier: boolean }) {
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
