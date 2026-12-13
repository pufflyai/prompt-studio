import { Box, Button, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { LogoLoader, resolveIconComponent, Tooltip } from "@pstdio/ui";
import { useState } from "react";
import { MemoryList } from "./memory-card";
import { ErrorMessage, LoadingIndicator, type ScreenProps, type Translate, usePages, useRead } from "./shared";

const Chevron = resolveIconComponent("chevron-right");
const Settings = resolveIconComponent("settings");
const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

interface ProposalProps extends ScreenProps {
  memoryRevision: string;
  editing: boolean;
  refresh(): Promise<void>;
}

interface ProposalContent {
  candidate: { reason: string };
  messages: { id: string; text: string }[];
  before: string;
  after: string;
}

export function ProposalReview({
  t,
  proposal,
  onDecide,
  busy,
  stale,
  editing,
}: {
  t: Translate;
  proposal: ProposalContent;
  onDecide?(decision: "approve" | "reject"): void;
  busy?: boolean;
  stale?: boolean;
  editing?: boolean;
}) {
  return (
    <Stack gap="sm" textStyle="paragraph/S/regular" overflowWrap="anywhere">
      <Text>{proposal.candidate.reason}</Text>
      <Box as="details">
        <Box as="summary" cursor="pointer" color="fg.muted">
          {t("proposals.source", "Source messages")}
        </Box>
        {proposal.messages.map(({ id, text }) => (
          <Text key={id} whiteSpace="pre-wrap" mt="xs" borderStartWidth="2px" ps="sm">
            {text}
          </Text>
        ))}
      </Box>
      {[
        { label: t("proposals.before", "Before"), text: proposal.before },
        { label: t("proposals.after", "After"), text: proposal.after },
      ].map(({ label, text }) => (
        <Stack key={label} gap="xs">
          <Text color="fg.muted" textStyle="label/S/medium">
            {label}
          </Text>
          <Text whiteSpace="pre-wrap">{text || t("proposals.empty", "Empty")}</Text>
        </Stack>
      ))}
      {onDecide && (
        <>
          {stale && (
            <Text color="fg.muted">
              {t("proposals.stale", "Memory has changed. Reject this proposal and request a new review.")}
            </Text>
          )}
          <HStack justify="end">
            {busy && <LogoLoader boxSize="4" />}
            <Button size="xs" variant="ghost" disabled={busy || editing} onClick={() => onDecide("reject")}>
              {t("proposals.reject", "Reject")}
            </Button>
            <Button size="xs" disabled={busy || editing || stale} onClick={() => onDecide("approve")}>
              {t("proposals.approve", "Approve")}
            </Button>
          </HStack>
        </>
      )}
    </Stack>
  );
}

function ReviewDetails({ client, id, memoryRevision, editing, refresh, t }: ProposalProps & { id: string }) {
  const query = useRead(client, () => client.commands["learning.show"]({ proposalId: id }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const proposal = query.data;
  if (query.error) return <ErrorMessage t={t} error={query.error} onRetry={query.refresh} />;
  if (!proposal) return <LoadingIndicator t={t} />;
  if (!("candidate" in proposal)) return <Text color="fg.muted">{proposal.reason ?? proposal.state}</Text>;
  const decide = async (choice: "approve" | "reject") => {
    setBusy(true);
    setError(undefined);
    try {
      const command = choice === "approve" ? client.commands["learning.approve"] : client.commands["learning.reject"];
      await command({
        proposalId: id,
        expectedRevision: proposal.revision,
        expectedMemoryRevision: proposal.memoryRevision,
      });
      await refresh();
    } catch (cause) {
      setError(String(cause));
      await query.refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack gap="sm">
      {proposal.reviewHarness && (
        <Text color="fg.muted" textStyle="label/S/regular">
          {proposal.reviewHarness.label} · {proposal.reviewHarness.harness.model}
        </Text>
      )}
      <ProposalReview
        t={t}
        proposal={proposal}
        editing={editing}
        busy={busy || query.loading}
        stale={memoryRevision !== proposal.memoryRevision}
        onDecide={proposal.state === "pending" ? decide : undefined}
      />
      <ErrorMessage t={t} error={error} />
    </Stack>
  );
}

function ProposalList(props: ProposalProps & { history: boolean }) {
  const { client, agentId, t, history } = props;
  const query = usePages(client, (cursor) => client.commands["ui.proposals.list"]({ agentId, cursor, history }));
  const [expanded, setExpanded] = useState<string>();
  if (!query.data && query.loading) return <LoadingIndicator t={t} />;
  return (
    <>
      <ErrorMessage t={t} error={query.error} onRetry={query.retry} />
      {!query.items.length && !query.error && (
        <Text color="fg.muted" textStyle="paragraph/S/regular">
          {history ? t("proposals.noReviews", "No reviews yet.") : t("proposals.noPending", "No pending proposals.")}
        </Text>
      )}
      {!!query.items.length && (
        <MemoryList>
          {query.items.map((item) => {
            const open = expanded === item.id;
            return (
              <Box key={item.id}>
                <Button
                  variant="ghost"
                  size="sm"
                  width="full"
                  justifyContent="start"
                  aria-expanded={open}
                  onClick={() => setExpanded(open ? undefined : item.id)}
                >
                  {Chevron && (
                    <Box as="span" transform={open ? "rotate(90deg)" : undefined}>
                      <Chevron />
                    </Box>
                  )}
                  <Text as="span" truncate>
                    {item.state === "pending" ? t("learning.proposal", "Review proposed memory") : item.state}
                  </Text>
                  <Text as="span" color="fg.muted" ml="auto">
                    {date.format(new Date(item.createdAt))}
                  </Text>
                </Button>
                {open && (
                  <Box p="sm">
                    <ReviewDetails
                      {...props}
                      id={item.id}
                      refresh={async () => {
                        await Promise.all([props.refresh(), query.refresh()]);
                      }}
                    />
                  </Box>
                )}
              </Box>
            );
          })}
        </MemoryList>
      )}
      {query.end}
    </>
  );
}

export function MemoryProposals(props: ProposalProps) {
  const { t, client, agentId } = props;
  const [history, setHistory] = useState(false);
  const [error, setError] = useState<string>();
  const settings = t("learning.settings", "Learning settings");
  return (
    <Stack gap="sm" mt="sm">
      <HStack flexWrap="wrap">
        <Text as="h2" textStyle="label/M/medium" me="auto">
          {t("agents.reviewLearnedMemory", "Review proposals")}
        </Text>
        <Button size="xs" variant="ghost" color="fg.muted" onClick={() => setHistory(!history)}>
          {history ? t("proposals.pending", "Pending only") : t("proposals.all", "All reviews")}
        </Button>
        <Tooltip content={settings}>
          <IconButton
            size="xs"
            variant="ghost"
            aria-label={settings}
            onClick={() => {
              setError(undefined);
              void client.commands["learning.open-settings"]({ agentId }).catch((cause) => setError(String(cause)));
            }}
          >
            {Settings && <Settings />}
          </IconButton>
        </Tooltip>
      </HStack>
      <ErrorMessage t={t} error={error} />
      <ProposalList key={String(history)} {...props} history={history} />
    </Stack>
  );
}
