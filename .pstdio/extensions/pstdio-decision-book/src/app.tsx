import { Button, Stack, Text } from "@chakra-ui/react";
import type { WebviewHostProps } from "@pstdio/sdk/extensions";
import { AlertMessage, DeleteConfirmationModal, ScrollArea } from "@pstdio/ui";
import { AdaptiveTabs } from "./adaptive-tabs";
import { AuthoringForm } from "./authoring-form";
import { BookBrowser } from "./book-browser";
import type { BookClient } from "./client";
import { decisionKind } from "./decision-list";
import { DecisionWorkspace } from "./decision-workspace";
import { views } from "./decisions";
import type { BookData } from "./read";
import { ReviewList } from "./review-list";
import { useAuthoring } from "./use-authoring";

interface Props {
  client: BookClient;
  hostProps: WebviewHostProps;
}
export function BookApp(props: Props) {
  const { client, hostProps } = props;
  const state = useAuthoring(client, hostProps);
  const { data, section } = state;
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
  const { resource, isRecord, record, decisions, view } = resolveView(data, hostProps, Boolean(section));
  return (
    <Stack h="100dvh" minH="0" minW="0" gap="0" bg="bg" color="fg">
      {!resource && data.exists && (
        <Stack px="md" py="xs" borderBottomWidth="1px" borderColor="border.subtle">
          <AdaptiveTabs
            name="Decision views"
            labels={[...views, "Findings", "Suggestions"]}
            current={section ?? view}
            select={(review) => state.run(() => client.page.updateParams({ review }))}
          />
        </Stack>
      )}
      {isRecord && !record && <AlertMessage status="error" title="This record is unavailable in this workspace." />}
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
      {data.exists && section ? (
        <ScrollArea flex="1" minH="0">
          <Stack p="lg">
            <ReviewList
              data={data}
              section={section}
              focusedId={state.focusedId}
              client={client}
              run={state.run}
              onOpen={state.open}
            />
          </Stack>
        </ScrollArea>
      ) : null}
      {data.exists && decisions && (
        <DecisionWorkspace
          client={client}
          data={data}
          state={state}
          projectId={hostProps.projectId!}
          record={record}
          view={view}
        />
      )}
      {data.exists && !section && !decisions && (!isRecord || record) ? (
        <BookBrowser
          rules={data.rules}
          chapters={data.chapters}
          onMove={state.move}
          chapter={state.chapter}
          selected={record?.id ?? state.selected}
          list={resource?.type === "chapter"}
          editor={state.editor}
          onSelect={state.open}
          onOpen={state.open}
          onEdit={state.edit}
          onRemove={state.setRemoving}
          onSave={state.save}
          onCancel={() => state.setEditor(null)}
        />
      ) : null}
      <DeleteConfirmationModal
        open={Boolean(state.removing)}
        onClose={() => state.setRemoving(null)}
        headline={`Propose removing ${state.removing?.ref ?? "rule"}?`}
        notificationText="Inspect the rule removal and incoming reference changes in Suggestions before applying them to the working branch."
        buttonText="Create removal suggestion"
        onDelete={state.remove}
      />
      {state.form && (
        <AuthoringForm
          key={JSON.stringify([data.workspaceId, state.form, state.chapter])}
          mode={state.form}
          chapter={state.chapter}
          data={data}
          client={client}
          isCurrentWorkspace={state.isCurrentWorkspace}
          onClose={() => {
            state.setForm(null);
            state.refresh();
          }}
          onSaved={state.formSaved}
          onDraftSaved={state.cacheDraft}
        />
      )}
    </Stack>
  );
}

function resolveView(data: BookData, hostProps: WebviewHostProps, section: boolean) {
  const resource = hostProps.resource;
  const isRecord = resource?.type === "idea" || resource?.type === "decision";
  const record = isRecord
    ? data.decisions.find((row) => row.id === resource.id && (resource.type !== "idea" || !row.canonical))
    : undefined;
  const decisions = (!resource && !section) || (record && !record.canonical);
  const review = String(hostProps.pageParams.review ?? "");
  const list = views.find((name) => name === review) ?? "Decisions";
  const view = record && decisionKind(record) === "idea" ? "Ideas" : list;
  return { resource, isRecord, record, decisions, view };
}
