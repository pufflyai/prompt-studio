import { Button, Card, HStack, Stack, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { MarkdownEditor, RichMessage } from "@pstdio/ui/rich-text";
import { useState } from "react";
import { acknowledgeDraft } from "./model";
import { RoutineSettings } from "./routine-settings";
import { SettingsView } from "./settings-view";
import { type Client, ErrorMessage, entry, type ScreenProps, useDraftGuard, useRead } from "./shared";

type Settings = Awaited<ReturnType<Client["commands"]["ui.settings.read"]>>;
interface SectionProps extends ScreenProps {
  data: Settings;
  refresh: () => Promise<void>;
}
function Instructions({ client, agentId, t, data, refresh }: SectionProps) {
  const [base, setBase] = useState(data.identity);
  const [draft, setDraft] = useState(base.markdown);
  const [editorKey, setEditorKey] = useState(data.identity.revision);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const dirty = draft !== base.markdown;
  useDraftGuard(dirty);
  const stale = data.identity.revision !== base.revision;
  return (
    <Stack gap="md">
      <Text color="fg.muted">
        {t("agents.instructionsFile", "Instructions (SOUL.md)")}
        {dirty ? ` · ${t("agents.unsaved", "Unsaved changes")}` : ""}
      </Text>
      <MarkdownEditor
        key={editorKey}
        isEditable
        ariaLabel={t("agents.identity", "Instructions")}
        defaultState={base.markdown}
        onChange={setDraft}
        fullWidth
      />
      <ErrorMessage error={error} t={t} />
      {stale && (
        <Card.Root variant="outline">
          <Card.Body>
            <Text>
              {t(
                "agents.instructionsChanged",
                "Instructions changed. Review the saved version before applying your draft.",
              )}
            </Text>
            <RichMessage key={data.identity.revision} defaultState={data.identity.markdown} fullWidth />
          </Card.Body>
        </Card.Root>
      )}
      <HStack>
        <Button
          size="sm"
          disabled={busy || !dirty}
          onClick={async () => {
            setBusy(true);
            setError(undefined);
            try {
              const saved = await client.commands["identity.update"]({
                agentId,
                expectedRevision: base.revision,
                markdown: draft,
              });
              setBase({ ...base, revision: saved.revision, markdown: draft });
              await refresh();
            } catch (cause) {
              setError(String(cause));
              await refresh();
            } finally {
              setBusy(false);
            }
          }}
        >
          {t("agents.save", "Save")}
        </Button>
        {stale && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setBase(data.identity);
              if (!dirty) {
                setDraft(data.identity.markdown);
                setEditorKey(data.identity.revision);
              }
            }}
          >
            {t("agents.useReviewedRevision", "Use reviewed revision")}
          </Button>
        )}
      </HStack>
    </Stack>
  );
}
function Memory({ client, agentId, t, data, refresh, onLearning }: SectionProps & { onLearning(): void }) {
  const [edit, setEdit] = useState<{
    entryId: string;
    isNew: boolean;
    content: string;
    revision: string;
    remove?: boolean;
  }>();
  const [reviewed, setReviewed] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useDraftGuard(!!edit);
  const latest = data.memory.entries.find((entry) => entry.entryId === edit?.entryId);
  const stale = !!edit && edit.revision !== data.memory.revision;
  const deleted = !!edit && !edit.isNew && !latest;
  const canApply = !stale || reviewed === data.memory.revision;
  const begin = (entry?: Settings["memory"]["entries"][number], remove = false) => {
    setError(undefined);
    setReviewed(undefined);
    setEdit({
      entryId: entry?.entryId ?? crypto.randomUUID(),
      isNew: !entry,
      content: entry?.content ?? "",
      revision: data.memory.revision,
      remove,
    });
  };
  return (
    <Stack gap="md">
      <HStack>
        <Text flex="1">
          {data.memory.used}/{data.memory.limit} {t("agents.characters", "characters")}
        </Text>
        <Button size="sm" variant="outline" disabled={!!edit} onClick={onLearning}>
          {t("agents.reviewLearnedMemory", "Review learned memory")}
        </Button>
        <Button size="sm" disabled={!!edit} onClick={() => begin()}>
          {t("agents.addMemory", "Add memory")}
        </Button>
      </HStack>
      {data.memory.entries.length === 0 && !edit && (
        <EmptyState
          title={t("agents.emptyMemory", "No memory yet")}
          description={t("agents.emptyMemoryDescription", "Add useful project context to carry into future sessions.")}
        />
      )}
      {data.memory.entries.map((entry) => (
        <Card.Root key={entry.entryId} variant="outline">
          <Card.Body gap="sm">
            <RichMessage key={entry.content} defaultState={entry.content} fullWidth />
            <HStack justify="end">
              <Button size="xs" variant="ghost" disabled={!!edit} onClick={() => begin(entry)}>
                {t("agents.edit", "Edit")}
              </Button>
              <Button size="xs" variant="ghost" disabled={!!edit} colorPalette="red" onClick={() => begin(entry, true)}>
                {t("agents.remove", "Remove")}
              </Button>
            </HStack>
          </Card.Body>
        </Card.Root>
      ))}
      {edit && (
        <Card.Root variant="outline">
          <Card.Body gap="md">
            {edit.remove ? (
              <Text>{t("agents.confirmRemoveMemory", "Remove this memory entry?")}</Text>
            ) : (
              <MarkdownEditor
                isEditable
                key={edit.entryId}
                ariaLabel={t("agents.memoryEntry", "Memory entry")}
                defaultState={edit.content}
                onChange={(content) => setEdit((current) => current && { ...current, content })}
                fullWidth
              />
            )}
            <Text color="fg.muted">{t("agents.unsaved", "Unsaved changes")}</Text>
            <ErrorMessage error={error} t={t} />
            {stale && (
              <Stack>
                <Text>
                  {t(
                    "agents.memoryChanged",
                    "Memory changed. Your draft is kept. Review the latest saved entry before applying it.",
                  )}
                </Text>
                {reviewed === data.memory.revision ? (
                  <>
                    {!deleted && (
                      <RichMessage
                        key={data.memory.revision}
                        defaultState={latest?.content ?? data.memory.entries.map((entry) => entry.content).join("\n\n")}
                        fullWidth
                      />
                    )}
                    {deleted && (
                      <Text>
                        {t("agents.memoryDeleted", "This entry was removed. It cannot be overwritten by this draft.")}
                      </Text>
                    )}
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      setBusy(true);
                      setError(undefined);
                      try {
                        const saved = await client.commands["ui.settings.read"]({ agentId });
                        await refresh();
                        setReviewed(saved.memory.revision);
                      } catch (cause) {
                        setError(String(cause));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    {t("agents.reviewLatest", "Review latest")}
                  </Button>
                )}
              </Stack>
            )}
            <HStack>
              <Button
                size="sm"
                disabled={busy || !canApply || deleted || (!edit.remove && !edit.content.trim())}
                colorPalette={edit.remove ? "red" : undefined}
                onClick={async () => {
                  setBusy(true);
                  setError(undefined);
                  try {
                    const operation = edit.remove
                      ? { kind: "remove", entryId: edit.entryId }
                      : {
                          kind: edit.isNew ? "add" : "replace",
                          entryId: edit.entryId,
                          content: edit.content,
                          provenance: latest?.provenance ?? [{ kind: "user-authored" }],
                        };
                    const saved = await client.commands["memory.apply"]({
                      agentId,
                      expectedRevision: stale ? reviewed! : edit.revision,
                      operations: [operation],
                    });
                    await refresh();
                    setEdit((current) => acknowledgeDraft(current, edit, { revision: saved.revision, isNew: false }));
                    setReviewed(undefined);
                  } catch (cause) {
                    setError(String(cause));
                    await refresh();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                {edit.remove ? t("agents.removeMemory", "Remove entry") : t("agents.saveEntry", "Save entry")}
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
export function AgentSettings(props: ScreenProps) {
  const { client, agentId, section, locale, t } = props;
  const [navigationError, setNavigationError] = useState<string>();
  const query = useRead(client, () => client.commands["ui.settings.read"]({ agentId }));
  return (
    <SettingsView
      t={t}
      section={section}
      error={navigationError ?? query.error}
      onRetry={() => {
        void query.refresh();
      }}
      onConfiguration={() => {
        setNavigationError(undefined);
        void client.commands["open-configuration"]({ agentId }).catch((cause) => setNavigationError(String(cause)));
      }}
      onExternalApproval={() => {
        setNavigationError(undefined);
        void client.commands["open-external-approval"]({ agentId, locale }).catch((cause) =>
          setNavigationError(String(cause)),
        );
      }}
      instructions={query.data && <Instructions {...props} data={query.data} refresh={query.refresh} />}
      memory={
        query.data && (
          <Memory
            {...props}
            data={query.data}
            refresh={query.refresh}
            onLearning={() => {
              setNavigationError(undefined);
              void client.commands["learning.open"]({ agentId }).catch((cause) => setNavigationError(String(cause)));
            }}
          />
        )
      }
      routines={query.data && <RoutineSettings {...props} />}
    />
  );
}
export default entry(AgentSettings);
