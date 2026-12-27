import { Button, HStack, Icon, Skeleton, Stack, Text } from "@chakra-ui/react";
import type { GuestHost } from "@pstdio/sdk/extensions";
import { createReactView } from "@pstdio/sdk/extensions/react";
import { EmptyState, ListRow, ScrollArea, SimpleCard, TagEditorHeading } from "@pstdio/ui";
import { CalendarDays, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { plannerSchemaChanged } from "../events";
import { createMilestoneClient } from "../milestones/client";
import { MilestoneDialog, type MilestoneEditor } from "../milestones/milestone-dialog";
import { usePlannerQuery } from "./use-planner-query";
import { TicketSettings } from "./view-root";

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

export function MilestonesSettings({ host }: { host: GuestHost }) {
  const [client] = useState(() => createMilestoneClient(host));
  const [editor, setEditor] = useState<MilestoneEditor>();
  const { value, error, retry } = usePlannerQuery(
    client,
    client.commands["timeline.settings.read"].query(undefined, { events: [plannerSchemaChanged] }),
  );
  return (
    <ScrollArea h="full" minH="0">
      <Stack maxW="3xl" w="full" mx="auto" px="lg" pb="lg" gap="lg">
        {error ? <SettingsReadError message={String(error)} onRetry={retry} /> : null}
        {value ? (
          <Stack gap="2xs">
            <HStack minH="tag-editor-row">
              <TagEditorHeading>Milestones</TagEditorHeading>
            </HStack>
            <SimpleCard overflow="hidden">
              {value.deadlines.map((deadline) => (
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
                  onActivate={() => setEditor({ deadline })}
                />
              ))}
              {value.deadlines.length ? null : <EmptyState title="No milestones" size="sm" py="sm" />}
              <ListRow
                variant="full-width"
                role="button"
                minH="tag-editor-row"
                label="Add milestone"
                icon={<Icon as={Plus} boxSize="icon-xs" />}
                onActivate={() => setEditor({})}
              />
            </SimpleCard>
          </Stack>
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
        <MilestoneDialog
          editor={editor}
          client={client}
          onDone={() => setEditor((current) => (current === editor ? undefined : current))}
        />
      ) : null}
    </ScrollArea>
  );
}

export default createReactView(({ host }) => (
  <TicketSettings>
    <MilestonesSettings host={host} />
  </TicketSettings>
));
