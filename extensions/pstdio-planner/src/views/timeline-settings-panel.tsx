import { Button, HStack, Icon, Skeleton, Stack, Text } from "@chakra-ui/react";
import { defineExtensionView, type GuestHost } from "@pstdio/sdk/extensions";
import { EmptyState, ListRow, ScrollArea, SimpleCard, TagEditorHeading } from "@pstdio/ui";
import { CalendarDays, Pencil, Plus, Tag } from "lucide-react";
import { type ReactNode, useState } from "react";
import { plannerSchemaChanged } from "../events";
import { PlanCreationDialog, type PlanEditor } from "../timeline/view/plan-creation-dialog";
import { createPlanClient } from "../timeline/view/use-plan";
import { usePlannerQuery } from "../timeline/view/use-planner-query";
import { renderTicketRoot } from "./view-root";

interface SettingsReadErrorProps {
  message: string;
  onRetry: () => void;
}

function SettingsReadError(props: SettingsReadErrorProps) {
  const { message, onRetry } = props;
  return (
    <Stack gap="sm" align="start">
      <Text role="alert" color="fg.error">
        {message}
      </Text>
      <Button size="sm" variant="outline" onClick={onRetry}>
        Retry
      </Button>
    </Stack>
  );
}

interface SettingsGroupProps {
  title: string;
  addLabel: string;
  emptyLabel: string;
  error?: SettingsReadErrorProps;
  rows: ReactNode[];
  onAdd: () => void;
}

function SettingsGroup(props: SettingsGroupProps) {
  const { title, addLabel, emptyLabel, error, rows, onAdd } = props;
  return (
    <Stack gap="2xs">
      <HStack minH="tag-editor-row">
        <TagEditorHeading>{title}</TagEditorHeading>
      </HStack>
      <SimpleCard overflow="hidden">
        {error ? (
          <Stack p="sm">
            <SettingsReadError {...error} />
          </Stack>
        ) : (
          <>
            {rows.length ? rows : <EmptyState title={emptyLabel} size="sm" py="sm" />}
            <ListRow
              variant="full-width"
              role="button"
              minH="tag-editor-row"
              label={addLabel}
              icon={<Icon as={Plus} boxSize="icon-xs" />}
              onActivate={onAdd}
            />
          </>
        )}
      </SimpleCard>
    </Stack>
  );
}

export function TimelineSettings({ host }: { host: GuestHost }) {
  const [client] = useState(() => createPlanClient(host));
  const [editor, setEditor] = useState<PlanEditor>();
  const { value, error, retry } = usePlannerQuery(
    client,
    client.commands["timeline.settings.read"].query(undefined, { events: [plannerSchemaChanged] }),
  );
  const trackError = value && "trackError" in value ? value.trackError : undefined;
  return (
    <ScrollArea h="full" minH="0">
      <Stack maxW="3xl" w="full" mx="auto" px="lg" pb="lg" gap="lg">
        {error ? <SettingsReadError message={String(error)} onRetry={retry} /> : null}
        {value ? (
          <>
            <SettingsGroup
              title="Tracks"
              addLabel="Add track"
              emptyLabel="No tracks"
              error={trackError ? { message: trackError, onRetry: retry } : undefined}
              onAdd={() => setEditor({ kind: "track" })}
              rows={value.tracks.map((track) => (
                <ListRow
                  key={track.id}
                  variant="full-width"
                  role="button"
                  minH="tag-editor-row"
                  borderBottomWidth="1px"
                  borderColor="border.subtle"
                  label={track.name}
                  icon={<Icon as={Tag} boxSize="icon-xs" />}
                  endContent={<Icon as={Pencil} boxSize="icon-xs" color="fg.muted" />}
                  onActivate={() => setEditor({ kind: "track", track })}
                />
              ))}
            />
            <SettingsGroup
              title="Milestones"
              addLabel="Add milestone"
              emptyLabel="No milestones"
              onAdd={() => setEditor({ kind: "deadline" })}
              rows={value.deadlines.map((deadline) => (
                <ListRow
                  key={deadline.id}
                  variant="full-width"
                  role="button"
                  minH="tag-editor-row"
                  borderBottomWidth="1px"
                  borderColor="border.subtle"
                  label={deadline.name ?? deadline.date}
                  description={deadline.name ? deadline.date : undefined}
                  icon={<Icon as={CalendarDays} boxSize="icon-xs" />}
                  endContent={<Icon as={Pencil} boxSize="icon-xs" color="fg.muted" />}
                  onActivate={() => setEditor({ kind: "deadline", deadline })}
                />
              ))}
            />
          </>
        ) : null}
        {!value && !error ? (
          <Stack role="status" aria-label="Loading settings" gap="md">
            {[0, 1, 2, 3].map((id) => (
              <Skeleton key={id} variant="none" bg="bg.emphasized" h="8" borderRadius="xs" />
            ))}
          </Stack>
        ) : null}
      </Stack>
      {editor ? (
        <PlanCreationDialog
          editor={editor}
          client={client}
          onDone={() => setEditor((current) => (current === editor ? undefined : current))}
        />
      ) : null}
    </ScrollArea>
  );
}

export default defineExtensionView({
  render({ mount, host }) {
    return renderTicketRoot(mount, <TimelineSettings host={host} />);
  },
});
