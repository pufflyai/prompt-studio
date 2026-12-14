import { Button, Field, HStack, Stack, Text, Textarea } from "@chakra-ui/react";
import { Check, ClipboardCheck, Pencil, ShieldCheck, SkipForward, UserCheck } from "lucide-react";
import { useState } from "react";
import type { Audit, Verdict } from "./audit";
import { RuleTag } from "./book-resource-tag";
import { Choices, Section } from "./decision-details";
import { PullRequests } from "./decision-links";
import type { Decision } from "./decisions";

interface Props {
  busy: boolean;
  record: (verdict: Verdict) => Promise<Decision>;
  onRule: (ref: string) => void;
}
const assessment = {
  gap: "The rule leaves this choice open.",
  covered: "The linked rule already covers this choice.",
  local: "This choice applies to this task only.",
  conflict: "This choice conflicts with the linked rule.",
};
const authority = { before: "Ask first", review: "Review afterwards", delegate: "Delegate" };
export function AuditDetails({
  source,
  onRule,
  switchTo,
  discard,
  busy,
}: {
  source: Audit;
  onRule: (ref: string) => void;
  switchTo?: () => void;
  discard?: () => void;
  busy?: boolean;
}) {
  return (
    <Stack gap="md" overflowWrap="anywhere">
      <HStack gap="xs" flexWrap="wrap" color="fg.muted" textStyle="label/S/medium">
        <Text>{source.ticket}</Text>
        <ShieldCheck size={14} />
        <Text>{authority[source.approval]}</Text>
      </HStack>
      <Text textStyle="heading/M">{source.title}</Text>
      {source.context && <Text>{source.context}</Text>}
      <Text textStyle="paragraph/M/regular" color="fg.muted">
        {source.choice}
      </Text>
      <PullRequests urls={source.pullRequest ? [source.pullRequest] : []} />
      <Choices
        rationale={source.rationale}
        alternative={source.alternative}
        switchTo={switchTo}
        discard={discard}
        busy={busy}
      />
      <Section icon={ClipboardCheck} label="Evidence">
        <Text textStyle="paragraph/S/regular">{source.evidence}</Text>
        <Text textStyle="label/S/regular">
          Commit {source.commit.slice(0, 10)} {assessment[source.assessment]}
        </Text>
      </Section>
      <HStack>
        <RuleTag reference={source.ref} onOpen={onRule} />
      </HStack>
    </Stack>
  );
}
interface VoteProps extends Pick<Props, "record" | "busy" | "onRule"> {
  source: Audit;
  warn: (error: string) => void;
  later?: () => void;
}
export function AuditVote({ source, onRule, busy: working, record, warn, later }: VoteProps) {
  const [editing, edit] = useState(false);
  const [feedback, note] = useState("");
  const [saving, save] = useState(false);
  const busy = working || saving;
  const vote = async (verdict: Verdict["verdict"]) => {
    save(true);
    try {
      await record({ type: "audit", source, verdict, feedback: verdict === "change" ? feedback : "" });
    } catch (e) {
      save(false);
      warn(String(e));
    }
  };
  return (
    <>
      <AuditDetails
        source={source}
        onRule={onRule}
        switchTo={() => {
          edit(true);
          note(source.alternative ?? "");
        }}
      />
      {editing && (
        <Field.Root>
          <Field.Label>Feedback for future agents</Field.Label>
          <Textarea
            autoFocus
            maxLength={4000}
            value={feedback}
            rows={2}
            placeholder="What should change?"
            onChange={(event) => note(event.target.value)}
          />
        </Field.Root>
      )}
      <HStack flexWrap="wrap" borderTopWidth="1px" borderColor="border.subtle" pt="md">
        <Button
          size="sm"
          disabled={busy || (editing && !feedback.trim())}
          variant="outline"
          onClick={() => (editing ? vote("change") : edit(true))}
        >
          <Pencil />
          {editing ? "Save correction" : "Correct"}
        </Button>
        {editing ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              note("");
              edit(false);
            }}
          >
            Cancel
          </Button>
        ) : (
          <>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => vote("delegate")}>
              <UserCheck />
              Delegate
            </Button>
            {later && (
              <Button
                size="sm"
                disabled={busy}
                variant="ghost"
                onClick={() => {
                  note("");
                  edit(false);
                  later();
                }}
              >
                <SkipForward />
                Later
              </Button>
            )}
            <Button size="sm" variant="solid" ml="auto" disabled={busy} onClick={() => vote("agree")}>
              <Check />
              Agree
            </Button>
          </>
        )}
      </HStack>
    </>
  );
}
