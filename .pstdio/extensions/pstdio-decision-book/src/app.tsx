import { Button, Stack, Text } from "@chakra-ui/react";
import type { WebviewHostProps } from "@pstdio/sdk/extensions";
import { AlertMessage } from "@pstdio/ui";
import { PendingChanges } from "./book-amendment";
import type { BookClient } from "./client";
import { decisionKind } from "./decision-list";
import { DecisionWorkspace } from "./decision-workspace";
import { Glossary } from "./glossary";
import type { BookData } from "./read";
import { useAuthoring } from "./use-authoring";
import type { BookTab } from "./view";

interface Props {
  tab?: BookTab;
  client: BookClient;
  hostProps: WebviewHostProps;
}
export function BookApp(props: Props) {
  const { client, hostProps } = props;
  const state = useAuthoring(client, hostProps);
  const { data } = state;
  if (!data)
    return (
      <Stack p="lg">
        {state.error ? (
          <AlertMessage status="error" dismissible={false} title="Could not load the book">
            {state.error}
            <Button onClick={state.refresh}>Retry</Button>
          </AlertMessage>
        ) : (
          <Text>Loading decision book…</Text>
        )}
      </Stack>
    );
  if (props.tab === "Glossary")
    return (
      <Stack h="100dvh" bg="bg" color="fg">
        <Glossary term={String(hostProps.pageParams.term ?? "")} />
      </Stack>
    );
  const { isRecord, record } = resolveView(data, hostProps);
  return (
    <Stack h="100dvh" minH="0" minW="0" gap="0" bg="bg" color="fg">
      {isRecord && !record && (
        <AlertMessage status="error" dismissible={false} title="This record is unavailable in this workspace." />
      )}
      {state.error && (
        <AlertMessage status="error" title="Could not update the book" onClose={() => state.setError("")}>
          {state.error}
        </AlertMessage>
      )}
      {!data.exists ? (
        <Stack p="lg" gap="md">
          <Text>No canonical book exists in this revision.</Text>
        </Stack>
      ) : null}
      {data.exists &&
        (!isRecord || record) &&
        (props.tab === "Pending changes" ? (
          <PendingChanges key={data.workspaceId} data={data} state={state} client={client} />
        ) : (
          <DecisionWorkspace
            client={client}
            data={data}
            state={state}
            projectId={hostProps.projectId!}
            record={record}
            revisit={!props.tab && !hostProps.resource}
            view={record && decisionKind(record) === "idea" ? "Ideas" : (props.tab ?? "Decisions")}
          />
        ))}
    </Stack>
  );
}

function resolveView(data: BookData, hostProps: WebviewHostProps) {
  const resource = hostProps.resource;
  const isRecord = resource?.type === "idea" || resource?.type === "decision" || resource?.type === "requirement";
  const record = isRecord ? data.decisions.find((row) => row.id === resource.id) : undefined;
  return { isRecord, record };
}
