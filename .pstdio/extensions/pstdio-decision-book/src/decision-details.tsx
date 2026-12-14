import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { Activity } from "@pstdio/ui";
import { ArrowRightLeft, GitBranch, History, Link2, type LucideIcon, Scale } from "lucide-react";
import type { ReactNode } from "react";
import type { Props } from "./decision-card";
import { LinkedText } from "./decision-links";
import { decisionId } from "./decision-list";
import { type Decision, precedents, ruleRefs } from "./decisions";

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
export const competingIdeas = ({ item, items }: Pick<Props, "item" | "items">) =>
  item.canonical
    ? items.filter((row) => row.stage === "proposed" && row.proposal?.conflict && row.proposal.ref === item.id)
    : [];
interface Options {
  competing?: Decision[];
  review?: (row: Decision) => void;
  rationale?: string;
  alternative?: string;
  switchTo?: () => void;
  discard?: () => void;
  busy?: boolean;
}
export function Choices({ rationale, alternative, switchTo, discard, busy, review, competing = [] }: Options) {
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
              <Button size="sm" variant="ghost" disabled={busy} onClick={discard}>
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
            <Button size="sm" variant="outline" alignSelf="start" onClick={() => review?.(row)}>
              Review conflict · {decisionId(row)}
            </Button>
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
export function DecisionInfo({ item, items, amendments, review }: Props) {
  const active = new Set(competingIdeas({ item, items }).map((row) => row.id));
  const linked = (item.canonical ? [item.id] : ruleRefs(item.proposal))
    .flatMap((ref) => precedents(items, ref))
    .filter((other) => other.id !== item.id && !(active.has(other.id) && other.state === "propose"));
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
          {related.map((other) => {
            const row = items.find((r) => r.id === other.id)!;
            return (
              <Stack gap="xs" key={`${other.id}:${other.version}`}>
                <Button size="xs" variant="outline" alignSelf="start" onClick={() => review(row)}>
                  {decisionId(row)} · {labels[other.state as keyof typeof labels] ?? other.state} {other.verdict}
                </Button>
                <Text>{other.choice}</Text>
                {other.correction && <Text>{other.correction}</Text>}
              </Stack>
            );
          })}
        </Section>
      )}

      <Activity.Root>
        <Activity.Header title="History" />
        <Activity.Feed>
          <Activity.Timeline>
            {item.canonical &&
              amendments
                ?.filter((a) => a.operations.some((op) => (op.before ?? op.after)?.ref === item.id))
                .map((a) => (
                  <Activity.Event key={a.id} icon={<History size={12} />}>
                    <Text>
                      {a.appliedRevision ? "Applied" : "Proposed"} · {a.title} ·{" "}
                      {new Date(a.updatedAt).toLocaleString()}
                    </Text>
                    <Text>{a.reason}</Text>
                  </Activity.Event>
                ))}
            {item.canonical && (
              <Activity.Event icon={<History size={12} />}>
                <Text>
                  {item.canonical.status === "accepted" ? "Accepted" : "Proposed"} in {item.canonical.group} · {item.id}
                </Text>
              </Activity.Event>
            )}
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
            {item.createdAt && (
              <Activity.Event icon={<History size={12} />}>
                <Text>Idea captured · {new Date(item.createdAt).toLocaleString()}</Text>
              </Activity.Event>
            )}
          </Activity.Timeline>
        </Activity.Feed>
      </Activity.Root>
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
