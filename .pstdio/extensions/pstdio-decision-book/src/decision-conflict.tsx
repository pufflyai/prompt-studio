import { Button, HStack, Link, Stack, Text } from "@chakra-ui/react";
import { AlertMessage } from "@pstdio/ui";
import { ArrowUpRight, GitFork } from "lucide-react";
import type { ReactNode } from "react";
import type { Decision, Proposal } from "./decisions";

export function ConflictAlert({
  proposal,
  onRule,
  children,
}: {
  proposal: Proposal;
  onRule: (ref: string) => void;
  children: ReactNode;
}) {
  return (
    <AlertMessage
      role="alert"
      status="warning"
      icon={<GitFork />}
      title={
        <HStack gap="xs" flexWrap="wrap">
          <Text>Conflicts with</Text>
          <Link as="button" variant="underline" onClick={() => onRule(proposal.ref)}>
            {proposal.ref}
            <ArrowUpRight size={14} />
          </Link>
        </HStack>
      }
    >
      <Stack gap="sm">
        <Text>“{proposal.conflict}”</Text>
        {children}
      </Stack>
    </AlertMessage>
  );
}
export function Resolve({ busy, vote }: { busy: boolean; vote: (positive: boolean) => void }) {
  return (
    <HStack flexWrap="wrap">
      <Button size="sm" variant="outline" disabled={busy} onClick={() => vote(false)}>
        Keep current rule
      </Button>
      <Button size="sm" variant="solid" disabled={busy} onClick={() => vote(true)}>
        Use proposal
      </Button>
    </HStack>
  );
}
export function hasAmendment(item: Decision) {
  const event = [...item.history].reverse().find((e) => e.type === "approve" || e.type === "reopen");
  return event?.type === "approve" && event.draftAmendment;
}
