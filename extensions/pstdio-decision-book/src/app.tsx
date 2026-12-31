import { Button, Stack, Text } from "@chakra-ui/react";
import type { WebviewHostProps } from "@pstdio/sdk/extensions";
import { AlertMessage } from "@pstdio/ui";
import type { BookClient } from "./client";
import { decisionKind, matchesId } from "./decision-list";
import { DecisionWorkspace } from "./decision-workspace";
import { type Decision, type DecisionView, views } from "./decisions";
import { GuidelinesPage } from "./guidelines-page";
import type { BookData } from "./read";
import { useAuthoring } from "./use-authoring";
import type { BookTab } from "./view";

interface Props {
  tab?: BookTab;
  client: BookClient;
  hostProps: WebviewHostProps;
}
export function BookApp(props: Props) {
  if (props.tab === "Guidelines" || props.hostProps.resource?.type === "guideline")
    return <GuidelinesPage {...props} />;
  return <DecisionApp {...props} />;
}
function DecisionApp(props: Props) {
  const { client, hostProps } = props;
  const state = useAuthoring(client, hostProps);
  const { data } = state;
  if (!data)
    return (
      <Stack p="lg">
        {state.error ? (
          <AlertMessage status="error" title="Could not load the book">
            {state.error}
            <Button onClick={state.refresh}>Retry</Button>
          </AlertMessage>
        ) : (
          <Text>Loading decision book…</Text>
        )}
      </Stack>
    );
  const { isRecord, record } = resolveView(data, hostProps);
  return (
    <Stack h="100dvh" minH="0" minW="0" gap="0" bg="bg" color="fg">
      {isRecord && !record && <AlertMessage status="error" title="This record is unavailable in this workspace." />}
      {state.warning && <AlertMessage status="warning" title={state.warning} onClose={() => state.setWarning("")} />}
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
      {data.exists && (!isRecord || record) && (
        <DecisionWorkspace
          client={client}
          data={data}
          state={state}
          projectId={hostProps.projectId!}
          record={record}
          revisit={!props.tab && !hostProps.resource}
          view={viewOf(props.tab, record)}
        />
      )}
    </Stack>
  );
}

function viewOf(tab: BookTab | undefined, record?: Decision): DecisionView {
  if (record) return decisionKind(record) === "idea" ? "Ideas" : "Decisions";
  return views.find((view) => view === tab) ?? "Decisions";
}
function resolveView(data: BookData, hostProps: WebviewHostProps) {
  const resource = hostProps.resource;
  const isRecord = resource?.type === "idea" || resource?.type === "decision" || resource?.type === "rule";
  const record = isRecord ? data.decisions.find((row) => matchesId(row, resource.id)) : undefined;
  return { isRecord, record };
}
