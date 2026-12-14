import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { Activity } from "@pstdio/ui";
import { ArrowRightLeft, GitBranch, History, Link2, type LucideIcon, Scale } from "lucide-react";
import type { ReactNode } from "react";
import type { Props } from "./decision-card";
import { LinkedText } from "./decision-links";
import { type Decision, precedents, ruleRefs } from "./decisions";

export function EntryHeading({
  title,
  metadata,
  children,
}: {
  title: string;
  metadata: ReactNode;
  children: ReactNode;
}) {
  return (
    <Stack gap="sm" minW="0" overflowWrap="anywhere">
      <HStack flexWrap="wrap" color="fg.muted" gap="sm" textStyle="label/S/medium">
        {metadata}
      </HStack>
      <Text as="h2" textStyle="heading/M">
        <LinkedText text={title} />
      </Text>
      {children}
    </Stack>
  );
}
export type Panel = "Switch" | "Reopen" | "Approve" | "Correct" | "Retire" | "";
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
interface Options {
  rationale?: string;
  alternative?: string;
  switchTo?: () => void;
  discard?: () => void;
  busy?: boolean;
}
export function Choices({ rationale, alternative, switchTo, discard, busy }: Options) {
  return (
    <>
      {rationale && (
        <Section icon={Scale} label="Tradeoffs">
          <Text>
            <LinkedText text={rationale} />
          </Text>
        </Section>
      )}
      {alternative && (
        <Section icon={GitBranch} label="Alternatives">
          <Text>
            <LinkedText text={alternative} />
          </Text>
          <HStack flexWrap="wrap">
            {switchTo && (
              <Button alignSelf="start" variant="outline" size="sm" disabled={busy} onClick={switchTo}>
                <ArrowRightLeft />
                Switch to this idea
              </Button>
            )}
            {discard && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={discard}>
                Discard alternative
              </Button>
            )}
          </HStack>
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
  approve: "Approved",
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
export function DecisionInfo({ item, items }: Pick<Props, "item" | "items">) {
  const linked = (item.canonical ? [item.id] : ruleRefs(item.proposal))
    .flatMap((ref) => precedents(items, ref))
    .filter((other) => other.id !== item.id);
  const related = [...new Map(linked.map((other) => [`${other.id}:${other.version}`, other])).values()];
  const events = item.history
    .map((event, index) => ({ event, index }))
    .filter(({ event }) => event.type !== "priority")
    .reverse();
  const latest = events.find(({ event }) => event.type === "propose")?.index;
  return (
    <>
      {related.length > 0 && (
        <Section label="Related decisions" icon={Link2}>
          {related.map((other) => (
            <Stack gap="xs" key={`${other.id}:${other.version}`}>
              <Text textStyle="label/S/medium">
                {labels[other.state as keyof typeof labels] ?? other.state} {other.verdict}
              </Text>
              <Text>{other.choice}</Text>
              {other.correction && <Text>{other.correction}</Text>}
            </Stack>
          ))}
        </Section>
      )}
      {events.length > 0 && (
        <Activity.Root>
          <Activity.Header title="History" />
          <Activity.Feed>
            <Activity.Timeline>
              {events.map(({ event, index }) => (
                <Activity.Event key={index} icon={<History size={12} />}>
                  <Stack gap="xs" textStyle="paragraph/S/regular">
                    <HStack flexWrap="wrap">
                      <Text>
                        {event.type === "approve" && event.draftAmendment
                          ? "Approved and drafted a rule change"
                          : labels[event.type]}
                      </Text>
                      <Text color="fg.muted">{new Date(event.at).toLocaleString()}</Text>
                    </HStack>
                    <PastDecision event={event} earlier={index !== latest} />
                    {event.feedback && <Text>{event.feedback}</Text>}
                  </Stack>
                </Activity.Event>
              ))}
            </Activity.Timeline>
          </Activity.Feed>
        </Activity.Root>
      )}
    </>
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
