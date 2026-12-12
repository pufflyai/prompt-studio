import { Button, Field, HStack, Input, NativeSelect, Separator, Stack, Text, Textarea } from "@chakra-ui/react";
import { EmptyState, ScrollArea } from "@pstdio/ui";
import { useState } from "react";
import { useExampleStore } from "../example-store";
import { ExampleIcon } from "../icon";
import { type ExampleViewInput, usePageSelection } from "../view-context";
import { ziplinePriorities, ziplineStatuses } from "./zipline-attributes";
import type { ZiplineIssue } from "./zipline-data";
import { allZiplineIssues, ziplineStore } from "./zipline-state";

export { ziplineStore } from "./zipline-state";

interface IssueFieldProps<Value extends string> {
  label: string;
  value: Value;
  options: readonly Value[];
  onChange(value: Value): void;
}

const IssueField = <Value extends string>(props: IssueFieldProps<Value>) => (
  <Field.Root>
    <Field.Label>{props.label}</Field.Label>
    <NativeSelect.Root size="sm">
      <NativeSelect.Field
        value={props.value}
        onChange={(event) => {
          const value = props.options.find((option) => option === event.target.value);
          if (value) props.onChange(value);
        }}
      >
        {props.options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </NativeSelect.Field>
      <NativeSelect.Indicator />
    </NativeSelect.Root>
  </Field.Root>
);

export const IssueInspector = (props: { input: ExampleViewInput }) => {
  const { input } = props;
  const state = useExampleStore(ziplineStore);
  const issues = allZiplineIssues(state);
  const selectedId = usePageSelection(input.host) ?? input.host.page.location()?.resource?.id;
  // A draft belongs to the issue it was typed on; opening another issue starts a fresh one.
  const [draft, setDraft] = useState({ id: selectedId, text: "" });
  const comment = draft.id === selectedId ? draft.text : "";
  const setComment = (text: string) => setDraft({ id: selectedId, text });
  const issue = issues.find((item) => item.id === selectedId);
  if (!issue) return <EmptyState title="Open an issue to inspect it." />;
  const assignees = [...new Set(["Ari Park", ...issues.map((item) => item.assignee)])];
  const comments = state.comments?.[issue.id] ?? [];
  const patch = (change: Partial<ZiplineIssue>) =>
    ziplineStore.setState((current) => ({
      ...current,
      issues: { ...current.issues, [issue.id]: { ...issue, ...current.issues[issue.id], ...change } },
    }));
  return (
    <ScrollArea h="full">
      <Stack p="md" gap="md" fontFamily="heading">
        <Text color="fg.muted" fontFamily="mono" fontSize="sm">
          {issue.id}
        </Text>
        <Text as="h2" fontSize="2xl" fontWeight="semibold" lineHeight="1.2">
          {issue.title}
        </Text>
        <Field.Root>
          <Field.Label>Description</Field.Label>
          <Textarea
            aria-label="Issue description"
            minH="24"
            value={issue.summary}
            onChange={(event) => patch({ summary: event.target.value })}
          />
        </Field.Root>
        <IssueField
          label="Issue status"
          value={issue.status}
          options={ziplineStatuses}
          onChange={(status) =>
            ziplineStore.setState((current) => ({ ...current, statuses: { ...current.statuses, [issue.id]: status } }))
          }
        />
        <IssueField
          label="Priority"
          value={issue.priority}
          options={ziplinePriorities}
          onChange={(priority) => patch({ priority })}
        />
        <IssueField
          label="Assignee"
          value={issue.assignee}
          options={assignees}
          onChange={(assignee) => patch({ assignee })}
        />
        <Separator />
        <Text as="h3" fontWeight="semibold">
          Discussion
        </Text>
        {comments.map((text, index) => (
          <Text key={index}>
            <Text as="strong">Ari</Text> · {text}
          </Text>
        ))}
        <HStack
          as="form"
          gap="xs"
          onSubmit={(event) => {
            event.preventDefault();
            const text = comment.trim();
            if (!text) return;
            ziplineStore.setState((current) => ({
              ...current,
              comments: { ...current.comments, [issue.id]: [...(current.comments?.[issue.id] ?? []), text] },
            }));
            setComment("");
          }}
        >
          <Input
            aria-label="Comment"
            placeholder="Add a comment"
            size="sm"
            value={comment}
            onChange={(event) => setComment(event.target.value)}
          />
          <Button type="submit" size="sm" disabled={!comment.trim()} aria-label="Post comment">
            <ExampleIcon name="ArrowRight" size={14} />
          </Button>
        </HStack>
      </Stack>
    </ScrollArea>
  );
};
