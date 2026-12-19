import { Stack, Text } from "@chakra-ui/react";
import { accountEvents } from "@pstdio/sdk/extensions";
import { EmptyState } from "@pstdio/ui";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { acknowledgeDraft } from "./model";
import { AddRoutine, RoutineCard } from "./routine-card";
import { RoutineEditor } from "./routine-editor";
import { ErrorMessage, type ScreenProps, useDraftGuard, usePages } from "./shared";

export function RoutineSettings({ client, agentId, t, enabled }: ScreenProps & { enabled?: boolean }) {
  const query = usePages(client, (cursor) => client.commands["ui.routines.list"]({ agentId, cursor }), true);
  const refresh = query.refresh;
  useEffect(
    () =>
      client.events.subscribe(accountEvents.projectSyncChanged, () => {
        void refresh();
      }),
    [client, refresh],
  );
  const [edit, setEdit] = useState<{
    id?: string;
    revision?: string;
    name: string;
    prompt: string;
    time: string;
    timezone: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ message: string; deletionId?: string }>();
  const error = failure?.message;
  const [starting, setStarting] = useState<string>();
  const occurrences = useRef(new Map<string, string>());
  const addButton = useRef<HTMLButtonElement>(null);
  const deletionButton = useRef<HTMLButtonElement>(null);
  const focusedRoutine = useRef<string | null>(null);
  const [pendingFocus, setPendingFocus] = useState<string>();
  useLayoutEffect(() => {
    if (busy || edit) return;
    if (!pendingFocus) {
      if (focusedRoutine.current && document.activeElement === document.body) {
        const focused = query.items.find((item) => item.id === focusedRoutine.current);
        if (focused?.canDelete) setPendingFocus(focused.id);
        else addButton.current?.focus();
        focusedRoutine.current = null;
      }
      return;
    }
    if (document.activeElement === document.body) {
      const button = deletionButton.current;
      (button && !button.disabled ? button : addButton.current)?.focus();
    }
    setPendingFocus(undefined);
  }, [busy, edit, pendingFocus, query.items]);
  useDraftGuard(!!edit);
  const run = async (operation: () => Promise<void>, deletionId?: string) => {
    setBusy(true);
    setFailure(undefined);
    try {
      await operation();
    } catch (cause) {
      setFailure({ message: cause instanceof Error ? cause.message : String(cause), deletionId });
    } finally {
      setBusy(false);
      setStarting(undefined);
    }
  };

  // Ordering by next due time can move an edited routine beyond the loaded pages.
  const edited = query.items.find((item) => item.id === edit?.id);
  const trackedId = edit?.id ?? failure?.deletionId;
  const missingId = query.items.some((item) => item.id === trackedId) ? undefined : trackedId;
  const [removedId, setRemovedId] = useState<string>();
  useEffect(() => {
    if (!missingId || !query.data) return;
    let current = true;
    void client.commands["routines.show"]({ routineId: missingId }).then(
      (result) => {
        if (!current) return;
        setRemovedId("deleted" in result ? missingId : undefined);
        if ("deleted" in result && !("deleting" in result)) {
          setFailure((previous) => (previous?.deletionId === missingId ? undefined : previous));
        }
      },
      (cause) => {
        if (current)
          setFailure((previous) => previous ?? { message: cause instanceof Error ? cause.message : String(cause) });
      },
    );
    return () => {
      current = false;
    };
  }, [client, missingId, query.data]);
  const unavailable = !!edit?.id && (edited?.deleting || (!edited && removedId === edit.id));
  const editorError = failure?.deletionId ? undefined : error;
  const form = edit && (
    <RoutineEditor
      t={t}
      edit={edit}
      busy={busy}
      unavailable={unavailable}
      error={
        unavailable
          ? t("routines.unavailable", "This routine is no longer available. Copy your changes before cancelling.")
          : editorError
      }
      onChange={(patch) => setEdit((current) => current && { ...current, ...patch })}
      onCancel={() => {
        if (unavailable) setPendingFocus(edit.id);
        setEdit(undefined);
      }}
      onSave={() => {
        void run(async () => {
          const { id, revision, ...input } = edit;
          const saved =
            id && revision
              ? await client.commands["routines.configure"]({
                  routineId: id,
                  expectedRevision: revision,
                  ...input,
                })
              : await client.commands["routines.create"]({ agentId, ...input });
          await query.refresh();
          setEdit((current) => acknowledgeDraft(current, edit, { id: saved.id, revision: saved.revision }));
        });
      }}
    />
  );

  return (
    <Stack gap="md">
      {!edit && (
        <AddRoutine
          buttonRef={addButton}
          t={t}
          disabled={busy}
          onClick={() =>
            setEdit({
              name: "",
              prompt: "",
              time: "09:00",
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            })
          }
        />
      )}
      {query.items.some((item) => item.canDelete === false) && (
        <Text textStyle="paragraph/S/regular">
          {t("routines.localOnly", "Deleting routines requires a local project.")}
        </Text>
      )}
      {(query.error || (!edit && error)) && (
        <ErrorMessage error={query.error ?? error} onRetry={query.error ? query.retry : undefined} t={t} />
      )}
      {!query.items.some((routine) => routine.id === edit?.id) && form}
      {!query.loading && query.items.length === 0 && !edit && (
        <EmptyState
          title={t("routines.empty", "No routines yet")}
          description={t("routines.emptyDescription", "Save a prompt to run daily or on demand.")}
        />
      )}
      {query.items.map((routine) => (
        <Stack
          key={routine.id}
          gap="xs"
          onFocus={() => {
            focusedRoutine.current = routine.id;
          }}
          onBlur={(event) => {
            if (event.relatedTarget) focusedRoutine.current = null;
          }}
        >
          {edit?.id === routine.id ? (
            form
          ) : (
            <RoutineCard
              key={routine.revision}
              t={t}
              routine={routine}
              canRun={enabled}
              running={starting === routine.id || routine.active}
              busy={busy || !!edit}
              onRun={() => {
                void run(async () => {
                  setStarting(routine.id);
                  const key = occurrences.current.get(routine.id) ?? new Date().toISOString();
                  occurrences.current.set(routine.id, key);
                  const result = await client.commands["routines.run"]({ routineId: routine.id, key });
                  occurrences.current.delete(routine.id);
                  if (result.status === "failed" || result.status === "cancelled" || result.status === "skipped") {
                    throw new Error(
                      t(
                        "routines.runSkipped",
                        "The routine could not start. Check that Supervisor is on and available.",
                      ),
                    );
                  }
                  await query.refresh();
                });
              }}
              onEdit={() => {
                void run(async () => {
                  const saved = await client.commands["routines.show"]({
                    routineId: routine.id,
                  });
                  if ("deleted" in saved) return query.refresh();
                  const { id, revision, name, prompt, time, timezone } = saved;
                  setEdit({ id, revision, name, prompt, time, timezone });
                });
              }}
              deletionRef={pendingFocus === routine.id ? deletionButton : undefined}
              onDelete={() => {
                setPendingFocus(routine.id);
                void run(async () => {
                  try {
                    await client.commands["routines.delete"]({
                      routineId: routine.id,
                      expectedRevision: routine.revision,
                    });
                    occurrences.current.delete(routine.id);
                  } finally {
                    await query.refresh();
                  }
                }, routine.id);
              }}
              onPause={() => {
                void run(async () => {
                  await client.commands["routines.pause"]({
                    routineId: routine.id,
                    expectedRevision: routine.revision,
                    enabled: !routine.enabled,
                  });
                  await query.refresh();
                });
              }}
            />
          )}
        </Stack>
      ))}
      {query.end}
    </Stack>
  );
}
