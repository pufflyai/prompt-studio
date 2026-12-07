import { Button, HStack, Icon, Skeleton, Stack, Text } from "@chakra-ui/react";
import { defineExtensionView, type GuestHost } from "@pstdio/sdk/extensions";
import { EmptyState, ListRow, ScrollArea, SimpleCard, TagEditorHeading } from "@pstdio/ui";
import { CalendarDays, Pencil, Plus } from "lucide-react";
import { useState } from "react";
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
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)", alignItems: "start" }}>
      <Text role="alert" color="fg.error">
        {message}
      </Text>
      <Button size="sm" variant="outline" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

export function TimelineSettings({ host }: { host: GuestHost }) {
  const [client] = useState(() => createPlanClient(host));
  const [editor, setEditor] = useState<PlanEditor>();
  const { value, error, retry } = usePlannerQuery(
    client,
    client.commands["timeline.settings.read"].query(undefined, { events: [plannerSchemaChanged] }),
  );
  return (
    <ScrollArea h="full" minH="0">
      <Stack maxW="3xl" w="full" mx="auto" px="lg" pb="lg" gap="lg">
        {error ? <SettingsReadError message={String(error)} onRetry={retry} /> : null}
        {value ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)" }}>
            <HStack minH="tag-editor-row">
              <TagEditorHeading>Milestones</TagEditorHeading>
            </HStack>
            <SimpleCard style={{ overflow: "hidden" }}>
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
                  onActivate={() => setEditor({ kind: "deadline", deadline })}
                />
              ))}
              {value.deadlines.length ? null : (
                <EmptyState title="No milestones" size="sm" style={{ paddingBlock: "var(--pstdio-space-sm)" }} />
              )}
              <ListRow
                variant="full-width"
                role="button"
                minH="tag-editor-row"
                label="Add milestone"
                icon={<Icon as={Plus} boxSize="icon-xs" />}
                onActivate={() => setEditor({ kind: "deadline" })}
              />
            </SimpleCard>
          </div>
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
