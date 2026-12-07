import { createWebviewClient, type GuestHost, type WebviewEditingSession } from "@pstdio/sdk/extensions";
import {
  DeleteConfirmationModal,
  ScrollArea,
  SegmentedControl,
  SimpleCard,
  TagEditor,
  TagEditorHeading,
} from "@pstdio/ui";
import { Button } from "@ui-sdk/react/button";
import { Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { readTicketTagsCommand } from "../commands/ticket-tags";
import { plannerSchemaChanged } from "../events";
import type { readStatusSettings } from "../ticket-status-settings";
import { InlineText } from "../timeline/view/inline-edit";
import {
  editPlannerSettings,
  type PlannerSettingsGroup,
  type PlannerSettingsKind,
  type PlannerSettingsState,
  plannerSettingsGroups,
  statusSettingsState,
  tagSettingsState,
} from "./planner-settings-model";
import "./planner-view.css";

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
        <p role="alert" className="planner-view-error">
          {error}
        </p>
        <Button
          data-size="sm"
          data-variant="outline"
          style={{ alignSelf: "start" }}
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
      <div role="status" aria-label="Loading settings" className="planner-settings-page planner-settings-skeleton">
        {[0, 1, 2, 3].map((id) => (
          <div key={id} aria-hidden="true" />
        ))}
      </div>
    );
  return (
    <div
      style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, gap: "var(--pstdio-space-lg)" }}
    >
      {error ? (
        <p role="alert" className="planner-view-error">
          {error}
        </p>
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
    <ScrollArea style={{ height: "100%", minHeight: 0 }}>
      <div className="planner-settings-page">
        {error ? (
          <p role="alert" className="planner-view-error">
            {error}
          </p>
        ) : null}
        {kind === "tags" ? (
          <Button
            data-size="sm"
            data-variant="outline"
            style={{ alignSelf: "start" }}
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
            <Plus size={14} aria-hidden="true" />
            Add tag
          </Button>
        ) : null}
        {groups.map((group) => (
          <div key={group.id} style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)" }}>
            <div className="planner-settings-collection-header">
              {kind === "tags" ? (
                <InlineText
                  key={group.id}
                  value={group.name}
                  label={group.name}
                  selectOnFocus
                  onSave={async (name) => {
                    if (!name) throw new Error("A tag name is required.");
                    update(groups.map((entry) => (entry.id === group.id ? { ...entry, name } : entry)));
                  }}
                />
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
                  <Button
                    data-size="xs"
                    data-variant="destructive-ghost"
                    aria-label={`Delete ${group.name}`}
                    onClick={() => setDeleting(group.id)}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              ) : null}
            </div>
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
      </div>
    </ScrollArea>
  );
};
