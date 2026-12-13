import { Button, Card, HStack, Input, Stack, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { MarkdownEditor, RichMessage } from "@pstdio/ui/rich-text";
import { useState } from "react";
import { acknowledgeDraft } from "./model";
import { ErrorMessage, type ScreenProps, useDraftGuard, usePages } from "./shared";

export function RoutineSettings({ client, agentId, t }: ScreenProps) {
  const query = usePages(client, (cursor) => client.commands["ui.routines.list"]({ agentId, cursor }));
  const [edit, setEdit] = useState<{
    id?: string;
    revision?: string;
    prompt: string;
    time: string;
    timezone: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useDraftGuard(!!edit);
  const run = async (operation: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await operation();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack gap="md">
      <HStack>
        <Button
          size="sm"
          disabled={!!edit || busy}
          onClick={() =>
            setEdit({ prompt: "", time: "09:00", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })
          }
        >
          {t("routines.create", "Add routine")}
        </Button>
      </HStack>
      <ErrorMessage
        error={edit ? query.error : (error ?? query.error)}
        onRetry={() => {
          void query.retry();
        }}
        t={t}
      />
      {!query.loading && query.items.length === 0 && (
        <EmptyState
          title={t("routines.empty", "No routines yet")}
          description={t("routines.emptyDescription", "Add a prompt to run on a daily schedule.")}
        />
      )}
      {query.items.map((routine) => (
        <Card.Root key={routine.id} variant="outline">
          <Card.Body gap="sm">
            <Text>
              {t("routines.daily", "Daily")} {routine.time} · {routine.timezone} ·{" "}
              {routine.enabled ? t("routines.enabled", "On") : t("routines.paused", "Paused")}
            </Text>
            <RichMessage defaultState={routine.promptPreview} fullWidth />
            <HStack>
              <Button
                size="xs"
                variant="ghost"
                disabled={busy || !!edit}
                onClick={() => {
                  void run(async () => {
                    const saved = await client.commands["routines.show"]({ routineId: routine.id });
                    setEdit({
                      id: saved.id,
                      revision: saved.revision,
                      prompt: saved.prompt,
                      time: saved.time,
                      timezone: saved.timezone,
                    });
                  });
                }}
              >
                {t("agents.edit", "Edit")}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                disabled={busy || edit?.id === routine.id}
                onClick={() => {
                  void run(async () => {
                    await client.commands["routines.pause"]({
                      routineId: routine.id,
                      expectedRevision: routine.revision,
                      enabled: !routine.enabled,
                    });
                    await query.refresh();
                  });
                }}
              >
                {routine.enabled ? t("routines.pause", "Pause") : t("routines.resume", "Resume")}
              </Button>
            </HStack>
          </Card.Body>
        </Card.Root>
      ))}
      {query.end}
      {edit && (
        <Card.Root variant="outline">
          <Card.Body gap="md">
            <Text color="fg.muted">{t("agents.unsaved", "Unsaved changes")}</Text>
            <ErrorMessage error={error} t={t} />
            <MarkdownEditor
              isEditable
              ariaLabel={t("routines.prompt", "Routine prompt")}
              defaultState={edit.prompt}
              onChange={(prompt) => setEdit((current) => current && { ...current, prompt })}
              fullWidth
            />
            <HStack>
              <label htmlFor="routine-time">{t("routines.dailyTime", "Daily time")}</label>
              <Input
                id="routine-time"
                type="time"
                value={edit.time}
                onChange={(event) => setEdit((current) => current && { ...current, time: event.target.value })}
              />
            </HStack>
            <HStack>
              <label htmlFor="routine-timezone">{t("routines.timezone", "Timezone")}</label>
              <Input
                id="routine-timezone"
                value={edit.timezone}
                onChange={(event) => setEdit((current) => current && { ...current, timezone: event.target.value })}
              />
            </HStack>
            <HStack>
              <Button
                size="sm"
                disabled={busy || !edit.prompt.trim() || !edit.time || !edit.timezone}
                onClick={() => {
                  void run(async () => {
                    const input = { prompt: edit.prompt, time: edit.time, timezone: edit.timezone };
                    const saved = edit.id
                      ? await client.commands["routines.configure"]({
                          routineId: edit.id,
                          expectedRevision: edit.revision!,
                          ...input,
                        })
                      : await client.commands["routines.create"]({ agentId, ...input });
                    await query.refresh();
                    setEdit((current) => acknowledgeDraft(current, edit, { id: saved.id, revision: saved.revision }));
                  });
                }}
              >
                {t("routines.save", "Save routine")}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEdit(undefined)}>
                {t("agents.cancel", "Cancel")}
              </Button>
            </HStack>
          </Card.Body>
        </Card.Root>
      )}
    </Stack>
  );
}
