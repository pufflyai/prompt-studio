import { Button } from "@chakra-ui/react";
import type { WebviewHostProps } from "@pstdio/sdk/extensions";
import { AlertMessage, DeleteConfirmationModal, Palette, ScrollArea } from "@pstdio/ui";
import { AuthoringForm } from "./authoring-form";
import { BookBrowser } from "./book-browser";
import { BookControls } from "./book-controls";
import type { BookClient } from "./client";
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
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "var(--pstdio-space-md, 0.5rem)",
          padding: "var(--pstdio-space-2xl)",
        }}
      >
        {state.error ? (
          <AlertMessage status="error" title="Could not load the book">
            {state.error}
            <Button onClick={state.refresh}>Retry</Button>
          </AlertMessage>
        ) : (
          <p>Loading requirement book…</p>
        )}
      </div>
    );
  const heading = section ?? data.chapters.find((chapter) => chapter.id === state.chapter)?.title ?? "Requirement book";
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100dvh",
        minHeight: 0,
        minWidth: 0,
        gap: 0,
        backgroundColor: "var(--ui-background)",
        color: "var(--ui-foreground)",
      }}
    >
      <BookControls
        data={data}
        heading={heading}
        section={section}
        client={client}
        run={state.run}
        onSearch={() => state.setSearch(true)}
      />
      {state.error && (
        <AlertMessage status="error" title="Could not update the book" onClose={() => state.setError("")}>
          {state.error}
        </AlertMessage>
      )}
      {!data.exists ? (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            padding: "var(--pstdio-space-2xl)",
            gap: "var(--pstdio-space-xl)",
          }}
        >
          <p>No canonical book exists in this revision.</p>
          <p style={{ color: "var(--ui-muted-foreground)" }}>
            Choose a working workspace containing the migrated book. Accepted intent appears when that repository
            migration reaches the target branch.
          </p>
        </div>
      ) : null}
      {data.exists && section ? (
        <ScrollArea flex="1" minH="0">
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "var(--pstdio-space-md, 0.5rem)",
              padding: "var(--pstdio-space-2xl)",
            }}
          >
            <ReviewList
              data={data}
              section={section}
              focusedId={state.focusedId}
              client={client}
              run={state.run}
              onOpen={state.open}
            />
          </div>
        </ScrollArea>
      ) : null}
      {data.exists && !section ? (
        <BookBrowser
          rules={data.rules}
          chapters={data.chapters}
          onMove={state.move}
          chapter={state.chapter}
          selected={state.selected}
          editor={state.editor}
          onSelect={state.open}
          onOpen={state.open}
          onEdit={state.edit}
          onRemove={state.setRemoving}
          onSave={state.save}
          onCancel={() => state.setEditor(null)}
        />
      ) : null}
      <Palette
        open={state.search}
        label="Search requirements"
        placeholder="Find an RB / RBE reference, title, or statement…"
        onClose={() => state.setSearch(false)}
        entries={data.rules.map((rule) => ({
          id: rule.ref,
          label: rule.title,
          secondaryLabel: rule.ref,
          searchText: rule.statement,
          onActivate: () => {
            state.setSearch(false);
            state.open(rule.ref);
          },
        }))}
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
      <DeleteConfirmationModal
        open={Boolean(state.removing)}
        onClose={() => state.setRemoving(null)}
        headline={`Propose removing ${state.removing?.ref ?? "rule"}?`}
        notificationText="Inspect the rule removal and incoming reference changes in Suggestions before applying them to the working branch."
        buttonText="Create removal suggestion"
        onDelete={state.remove}
      />
    </div>
  );
}
