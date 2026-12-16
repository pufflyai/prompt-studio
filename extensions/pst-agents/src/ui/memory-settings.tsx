import { Button, Card, createListCollection, Field, HStack, Portal, Select, Stack, Text } from "@chakra-ui/react";
import { EmptyState, LazyRichMessage } from "@pstdio/ui";
import { LazyMarkdownEditor } from "@pstdio/ui/lazy-markdown-editor";
import { useState } from "react";
import type { MemoryOperation } from "../memory";
import { type MemoryCategory, memoryCategories } from "../memory-categories";
import { AddMemory, DeleteMemoryPrompt, MemoryCard, MemoryList, memoryCategoryLabel } from "./memory-card";
import { MemoryProposals } from "./memory-proposals";
import { acknowledgeDraft } from "./model";
import { type Client, ErrorMessage, type ScreenProps, useDraftGuard } from "./shared";

type Settings = Awaited<ReturnType<Client["commands"]["ui.settings.read"]>>;
interface MemorySettingsProps extends ScreenProps {
  data: Settings;
  refresh(): Promise<void>;
}
export function MemorySettings({ client, agentId, t, data, refresh }: MemorySettingsProps) {
  const [edit, setEdit] = useState<{
    entryId: string;
    isNew: boolean;
    content: string;
    category: MemoryCategory;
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
      category: entry?.category ?? "general",
      revision: data.memory.revision,
      remove,
    });
  };
  const categoryOptions = createListCollection({
    items: memoryCategories.map((value) => ({ value, label: memoryCategoryLabel(t, value) })),
  });
  const editor = edit && (
    <Card.Root variant="outline" borderRadius="xs">
      <Card.Body gap="md">
        {edit.remove ? (
          <DeleteMemoryPrompt t={t} content={edit.content} />
        ) : (
          <Stack gap="sm">
            <Select.Root
              size="sm"
              collection={categoryOptions}
              value={[edit.category]}
              onValueChange={({ value }) => {
                const category = categoryOptions.find(value[0])?.value;
                if (category) setEdit((current) => current && { ...current, category });
              }}
            >
              <Select.Label>{t("agents.memoryCategory", "Category")}</Select.Label>
              <Select.Control>
                <Select.Trigger>
                  <Select.ValueText />
                </Select.Trigger>
                <Select.IndicatorGroup>
                  <Select.Indicator />
                </Select.IndicatorGroup>
              </Select.Control>
              <Portal>
                <Select.Positioner>
                  <Select.Content>
                    {categoryOptions.items.map((item) => (
                      <Select.Item key={item.value} item={item}>
                        {item.label}
                        <Select.ItemIndicator />
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Positioner>
              </Portal>
            </Select.Root>
            <Field.Root>
              <Field.Label>{t("agents.memoryEntry", "Memory entry")}</Field.Label>
              <LazyMarkdownEditor
                isEditable
                key={edit.entryId}
                ariaLabel={t("agents.memoryEntry", "Memory entry")}
                defaultState={edit.content}
                onChange={(content) => setEdit((current) => current && { ...current, content })}
                fullWidth
              />
            </Field.Root>
          </Stack>
        )}
        {!edit.remove && <Text color="fg.muted">{t("agents.unsaved", "Unsaved changes")}</Text>}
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
                  <LazyRichMessage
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
                const tagged = { entryId: edit.entryId, category: edit.category };
                let operation: MemoryOperation;
                if (edit.remove) {
                  operation = { kind: "remove", entryId: edit.entryId };
                } else if (!edit.isNew && edit.content.trim() === latest?.content.trim()) {
                  operation = { ...tagged, kind: "categorize" };
                } else {
                  operation = {
                    ...tagged,
                    kind: edit.isNew ? "add" : "replace",
                    content: edit.content,
                    provenance: [{ kind: edit.isNew ? "user-authored" : "correction" }],
                  };
                }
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
            {edit.remove ? t("agents.deleteMemory", "Delete memory") : t("agents.saveEntry", "Save entry")}
          </Button>
          {!edit.isNew && !edit.remove && (
            <Button
              size="sm"
              variant="ghost"
              colorPalette="red"
              disabled={busy}
              onClick={() => {
                setEdit((current) => current && { ...current, remove: true });
              }}
            >
              {t("agents.remove", "Remove")}
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEdit(undefined)}>
            {t("agents.cancel", "Cancel")}
          </Button>
        </HStack>
      </Card.Body>
    </Card.Root>
  );
  return (
    <Stack gap="md">
      <HStack flexWrap="wrap">
        <AddMemory t={t} disabled={!!edit} onClick={() => begin()} />
      </HStack>
      {(edit?.isNew || deleted) && editor}
      {!data.memory.entries.length && !edit && (
        <EmptyState
          title={t("agents.emptyMemory", "No memory yet")}
          description={t("agents.emptyMemoryDescription", "Save project facts, preferences, and decisions here.")}
        />
      )}
      {data.memory.entries.length > 0 && (
        <MemoryList>
          {data.memory.entries.map((entry) =>
            entry.entryId === edit?.entryId ? (
              <Stack key={entry.entryId}>{editor}</Stack>
            ) : (
              <MemoryCard
                key={entry.entryId}
                content={entry.content}
                category={entry.category}
                t={t}
                disabled={!!edit}
                onEdit={() => begin(entry)}
                onDelete={() => begin(entry, true)}
              />
            ),
          )}
        </MemoryList>
      )}
      <Text textStyle="label/XS/regular" color="fg.muted">
        {data.memory.used} / {data.memory.limit} {t("agents.characters", "characters")}
      </Text>
      <MemoryProposals
        client={client}
        agentId={agentId}
        t={t}
        memoryRevision={data.memory.revision}
        editing={!!edit}
        refresh={refresh}
      />
    </Stack>
  );
}
