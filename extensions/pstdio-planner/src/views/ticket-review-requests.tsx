import "@pstdio/ui/style.css";
import { Stack, Text } from "@chakra-ui/react";
import { createWebviewClient, type GuestHost, type ResourceRef } from "@pstdio/sdk/extensions";
import { createReactView, useWebviewScope } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme, ScrollArea } from "@pstdio/ui";
import { useState } from "react";
import { PlannerReadError } from "./planner-read-error";
import { RequestWindowControls } from "./review-requests/request-window";
import { RequestsPanel } from "./review-requests/requests-panel";
import {
  type TicketRequestsClient,
  type TicketRequestsCommands,
  useTicketRequests,
} from "./use-ticket-review-requests";

interface HostProps {
  resource?: ResourceRef;
}

function TicketRequests(props: { client: TicketRequestsClient; resource: ResourceRef }) {
  const { client, resource } = props;
  const { value, error, retry, answer, openChat, offset, setOffset } = useTicketRequests(client, resource);
  return (
    <ScrollArea h="full">
      <Stack position="relative" p="md" gap="md" w="full" maxW="2xl" mx="auto">
        <PlannerReadError error={error} retry={retry} />
        <Text textStyle="label/L/medium">{resource.label ?? resource.shorthand}</Text>
        {value ? (
          <RequestsPanel
            row={{ requests: value.requests, requestErrors: value.errors }}
            onAnswer={answer}
            onOpenChat={openChat}
          />
        ) : null}
        {!value && !error ? <Text>Loading requests…</Text> : null}
        <RequestWindowControls result={value} offset={offset} move={setOffset} loading={!value} />
      </Stack>
    </ScrollArea>
  );
}

function TicketRequestsRoot({ host, resource }: HostProps & { host: GuestHost }) {
  const [client] = useState(() => createWebviewClient<TicketRequestsCommands>(host));
  const scope = useWebviewScope(client.queries);
  if (!resource) return <Text p="md">Open a ticket to read its requests.</Text>;
  return (
    <TicketRequests key={JSON.stringify([scope, resource.type, resource.id])} client={client} resource={resource} />
  );
}

export default createReactView<HostProps>(({ host, props }) => (
  <ChakraProvider value={psTheme}>
    <TicketRequestsRoot host={host} resource={props.resource} />
  </ChakraProvider>
));
