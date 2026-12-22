import { Stack, Text } from "@chakra-ui/react";
import type { ResourceRef } from "@pstdio/sdk/extensions";
import { ScrollArea } from "@pstdio/ui";
import { PlannerReadError } from "./planner-read-error";
import { RequestWindowControls } from "./review-requests/request-window";
import { RequestsPanel } from "./review-requests/requests-panel";
import type { ReviewViewProps } from "./review-view";
import { type TicketRequestsClient, useTicketRequests } from "./use-ticket-review-requests";

interface Props {
  client: TicketRequestsClient;
  resource: ResourceRef;
  t: ReviewViewProps["t"];
  pendingOnly?: boolean;
  onAnswered?: (reconciled: boolean) => void;
}

export function TicketRequests({ client, resource, pendingOnly = false, onAnswered, t }: Props) {
  const { value, error, retry, answer, openChat, offset, setOffset } = useTicketRequests(client, resource, pendingOnly);
  return (
    <ScrollArea h="full">
      <Stack position="relative" p="md" gap="md" w="full" maxW="2xl" mx="auto">
        <PlannerReadError
          dismissible={value !== undefined}
          retryLabel={t("requests.retry", "Retry")}
          error={error}
          retry={retry}
        />
        <Text textStyle="label/L/medium">{resource.label ?? resource.shorthand}</Text>
        {value && (
          <RequestsPanel
            t={t}
            row={{ requests: value.requests, requestErrors: value.errors }}
            pendingOnly={pendingOnly}
            heading={!pendingOnly}
            onAnswer={async (id, response) => {
              const { reconciled } = await answer(id, response);
              onAnswered?.(reconciled);
            }}
            onOpenChat={openChat}
          />
        )}
        {!value && !error && (
          <Text textStyle="label/S/regular">{t("reviewQueue.loadingRequests", "Loading requests…")}</Text>
        )}
        <RequestWindowControls result={value} offset={offset} move={setOffset} loading={!value} t={t} />
      </Stack>
    </ScrollArea>
  );
}
