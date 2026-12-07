import { Button, Editable, HStack, Icon, IconButton, Skeleton, Stack, Text, useRecipe } from "@chakra-ui/react";
import { createWebviewClient, type GuestHost, type WebviewEditingSession } from "@pstdio/sdk/extensions";
import {
  DeleteConfirmationModal,
  psTheme,
  ScrollArea,
  SegmentedControl,
  SimpleCard,
  TagEditor,
  TagEditorHeading,
} from "@pstdio/ui";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { readTicketTagsCommand } from "../commands/ticket-tags";
import { plannerSchemaChanged } from "../events";
import type { readStatusSettings } from "../ticket-status-settings";
import {
  editPlannerSettings,
  type PlannerSettingsGroup,
  type PlannerSettingsKind,
  type PlannerSettingsState,
  plannerSettingsGroups,
  statusSettingsState,
  tagSettingsState,
} from "./planner-settings-model";

type Commands = {
  "ticket-status.read-settings": typeof readStatusSettings;
  "ticket-tag.read": typeof readTicketTagsCommand;
};
export const PlannerCollectionEditor = (props: { host: GuestHost; kind: PlannerSettingsKind }) => {
  const { host, kind } = props;
  const [session, setSession] = useState<WebviewEditingSession<PlannerSettingsState>>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry restarts the initial read for the same document.
  useEffect(() => {
    let current: WebviewEditingSession<PlannerSettingsState> | undefined;
    let alive = true;
    const client = createWebviewClient<Commands>(host);
    const read = async () =>
      kind === "status"
        ? statusSettingsState((await client.commands["ticket-status.read-settings"]()).statuses)
        : tagSettingsState((await client.commands["ticket-tag.read"]()).tags);
    const open = async () => {
      const initial = await read();
      current = await client.editing.open({
        key: `settings.${kind}`,
        initial,
        save: { commandId: `${host.extensionId}.command.settings.save-collections`, params: { kind } },
      });
      if (alive) setSession(current);
      else await current.close();
    };
    void open().catch((error) => {
      if (alive) setError(String(error));
    });
    const unsubscribe = client.events.subscribe(plannerSchemaChanged, () => {
      if (current)
        void current.refresh(read).catch((error) => {
          if (alive) setError(String(error));
        });
    });
    return () => {
      unsubscribe();
      alive = false;
      void current?.close();
    };
  }, [host, kind, attempt]);
  if (error && !session)
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
        <Text role="alert" color="fg.error">
          {error}
        </Text>
        <Button
          size="sm"
          variant="outline"
          alignSelf="start"
          onClick={() => {
            setError(undefined);
            setAttempt((attempt) => attempt + 1);
          }}
        >
          Retry
        </Button>
      </div>
    );
  if (!session)
    return (
      <Stack role="status" aria-label="Loading settings" gap="md" maxW="3xl" w="full" mx="auto" px="lg">
        {[0, 1, 2, 3].map((id) => (
          <Skeleton key={id} variant="none" bg="bg.emphasized" h="8" borderRadius="xs" />
        ))}
      </Stack>
    );
  return (
    <div
      style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, gap: "var(--pstdio-space-lg)" }}
    >
      {error ? (
        <Text role="alert" color="fg.error">
          {error}
        </Text>
      ) : null}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "var(--pstdio-space-md, 0.5rem)",
          flex: "1",
          minHeight: 0,
        }}
      >
        <CollectionDraft session={session} kind={kind} onError={setError} />
      </div>
    </div>
  );
};
const CollectionDraft = (props: {
  session: WebviewEditingSession<PlannerSettingsState>;
  kind: PlannerSettingsKind;
  onError: (message: string) => void;
}) => {
  const { session, kind, onError } = props;
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const resetVersion =
    "resetVersion" in snapshot && typeof snapshot.resetVersion === "number" ? snapshot.resetVersion : 0;
  const handledReset = useRef(resetVersion);
  useEffect(() => {
    if (handledReset.current === resetVersion) return;
    handledReset.current = resetVersion;
    // Clear queued previews from the discarded fields before they can reappear.
    void session.cancel().catch((error) => onError(String(error)));
  }, [onError, resetVersion, session]);
  return <CollectionFields key={resetVersion} session={session} kind={kind} value={snapshot.value} />;
};

const CollectionFields = (props: {
  session: WebviewEditingSession<PlannerSettingsState>;
  kind: PlannerSettingsKind;
  value: PlannerSettingsState;
}) => {
  const { session, kind, value } = props;
  const deleteButton = useRecipe({ recipe: psTheme.getRecipe("button") });
  const groups = plannerSettingsGroups(value);
  const [deleting, setDeleting] = useState<string>();
  const [error, setError] = useState<string>();
  const update = (next: PlannerSettingsGroup[]) => {
    setError(undefined);
    void session
      .preview(editPlannerSettings(session.getSnapshot().value, next))
      .catch((error) => setError(String(error)));
  };
  return (
    <ScrollArea h="full" minH="0">
      <Stack gap="lg" maxW="3xl" w="full" mx="auto" px="lg" pb="lg">
        {error ? (
          <Text role="alert" color="fg.error">
            {error}
          </Text>
        ) : null}
        {kind === "tags" ? (
          <Button
            size="sm"
            variant="outline"
            alignSelf="start"
            onClick={() =>
              update([
                {
                  id: crypto.randomUUID(),
                  name: "New tag",
                  type: "single_select",
                  sortOrder: groups.length ? (groups[0].sortOrder ?? 0) - 1 : 0,
                  values: [],
                },
                ...groups,
              ])
            }
          >
            <Icon as={Plus} boxSize="icon-sm" />
            Add tag
          </Button>
        ) : null}
        {groups.map((group) => (
          <div key={group.id} style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)" }}>
            <HStack minH="tag-editor-row" justify="space-between" gap="xs">
              {kind === "tags" ? (
                <Editable.Root
                  key={group.name}
                  defaultValue={group.name}
                  selectOnFocus
                  onValueCommit={({ value }) => {
                    if (value.trim())
                      update(groups.map((entry) => (entry.id === group.id ? { ...entry, name: value.trim() } : entry)));
                  }}
                >
                  <Editable.Preview textStyle="label/L/medium" />
                  <Editable.Input textStyle="label/L/medium" />
                </Editable.Root>
              ) : (
                <TagEditorHeading>{group.name}</TagEditorHeading>
              )}
              {kind === "tags" ? (
                <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
                  <SegmentedControl
                    options={[
                      { value: "single_select", label: "Single" },
                      { value: "multi_select", label: "Multiple" },
                    ]}
                    value={group.type ?? "single_select"}
                    aria-label="Selection mode"
                    onValueChange={(type) =>
                      update(
                        groups.map((entry) =>
                          entry.id === group.id ? { ...entry, type: type as "single_select" | "multi_select" } : entry,
                        ),
                      )
                    }
                  />
                  <IconButton
                    size="xs"
                    css={deleteButton({ variant: "destructive-ghost", size: "xs" })}
                    aria-label={`Delete ${group.name}`}
                    onClick={() => setDeleting(group.id)}
                  >
                    <Icon as={Trash2} />
                  </IconButton>
                </div>
              ) : null}
            </HStack>
            <SimpleCard style={{ overflow: "hidden" }}>
              <TagEditor
                values={group.values}
                showColumnHeaders
                valueColumnLabel="Name"
                onValuesChange={(values) =>
                  update(groups.map((entry) => (entry.id === group.id ? { ...entry, values } : entry)))
                }
                onDeleteValue={(value) =>
                  update(
                    groups.map((entry) =>
                      entry.id === group.id
                        ? { ...entry, values: entry.values.filter((item) => item.id !== value.id) }
                        : entry,
                    ),
                  )
                }
                showDefault={kind === "status"}
                onSetDefault={(value) =>
                  update(
                    groups.map((entry) => ({
                      ...entry,
                      values: entry.values.map((item) => ({ ...item, isDefault: item.id === value.id })),
                    })),
                  )
                }
                actionsLabel="Commands"
                actionOptions={
                  kind === "status"
                    ? [
                        { value: "create", label: "Create" },
                        { value: "archive_all", label: "Archive all" },
                      ]
                    : undefined
                }
                addLabel={kind === "status" ? "Add state" : "Add option"}
                addName={kind === "status" ? "New status" : "New option"}
                deleteHeadline={kind === "status" ? "Delete status?" : "Delete tag option?"}
                deleteButtonText="Delete"
                deleteNotificationText={(value) => `Remove “${value.name}”?`}
              />
            </SimpleCard>
          </div>
        ))}
        <DeleteConfirmationModal
          open={deleting !== undefined}
          onClose={() => setDeleting(undefined)}
          onDelete={async () => {
            update(groups.filter((group) => group.id !== deleting));
            setDeleting(undefined);
          }}
          headline="Delete tag?"
          notificationText="This removes the tag and its values from tickets when you save."
          buttonText="Delete tag"
        />
      </Stack>
    </ScrollArea>
  );
};
