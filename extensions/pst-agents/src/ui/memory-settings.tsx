import { Button, Card, createListCollection, Field, HStack, Portal, Select, Stack, Text } from "@chakra-ui/react";
import { EmptyState, LazyRichMessage, TagSwatch } from "@pstdio/ui";
import { LazyMarkdownEditor } from "@pstdio/ui/lazy-markdown-editor";
import { useState } from "react";
import type { MemoryOperation } from "../memory";
import { groupMemories } from "../memory-categories";
import { categoryLabels } from "./category-labels";
import { AddMemory, DeleteMemoryPrompt, MemoryCard, MemoryList } from "./memory-card";
import { MemoryCategoryEditor } from "./memory-category-editor";
import { acknowledgeDraft, errorMessage } from "./model";
import { type Client, ErrorMessage, type ScreenProps, useDraftGuard } from "./shared";

type Settings = Awaited<ReturnType<Client["commands"]["ui.settings.read"]>>;
interface MemorySettingsProps extends ScreenProps {
  data: Settings;
  refresh(): Promise<void>;
}
export function MemorySettings({ client, agentId, t, locale, data, refresh }: MemorySettingsProps) {
  return (
    <MemoryPanel
      t={t}
      locale={locale}
      memory={data.memory}
      refresh={refresh}
      readLatest={async () => (await client.commands["ui.settings.read"]({ agentId })).memory.revision}
      apply={async (expectedRevision, operation) =>
        (await client.commands["memory.apply"]({ agentId, expectedRevision, operations: [operation] })).revision
      }
    />
  );
}

export type PanelMemory = Pick<Settings["memory"], "entries" | "categories" | "revision">;
interface PanelProps extends Pick<ScreenProps, "locale" | "t"> {
  memory: PanelMemory;
  refresh(): Promise<void>;
  readLatest(): Promise<string>;
  apply(expectedRevision: string, operation: MemoryOperation): Promise<string>;
}

type MemoryDraft = {
  entryId: string;
  isNew: boolean;
  content: string;
  category: string;
  revision: string;
  remove?: boolean;
};
function entryOperation(edit: MemoryDraft, latest?: string): MemoryOperation {
  if (edit.remove) return { kind: "remove", entryId: edit.entryId };
  const tagged = { entryId: edit.entryId, category: edit.category };
  if (!edit.isNew && edit.content.trim() === latest?.trim()) return { ...tagged, kind: "categorize" };
  return {
    ...tagged,
    kind: edit.isNew ? "add" : "replace",
    content: edit.content,
    provenance: [{ kind: edit.isNew ? "user-authored" : "correction" }],
  };
}

export function MemoryPanel(props: PanelProps) {
  const { t, memory, apply, refresh } = props;
  const [managing, setManaging] = useState(false);
  if (!managing) return <MemoryEntries {...props} manage={() => setManaging(true)} />;
  const groups = groupMemories(memory.categories, memory.entries);
  return (
    <MemoryCategoryEditor
      t={t}
      categories={memory.categories}
      used={new Set(groups.map((group) => group.category.id))}
      revision={memory.revision}
      close={() => setManaging(false)}
      save={async (revision, categories) => {
        try {
          await apply(revision, { kind: "set-categories", categories });
        } finally {
          await refresh();
        }
      }}
    />
  );
}

function MemoryEntries({ memory, t, locale, refresh, readLatest, apply, manage }: PanelProps & { manage(): void }) {
  const groups = groupMemories(memory.categories, memory.entries);
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const [edit, setEdit] = useState<MemoryDraft>();
  const [reviewed, setReviewed] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useDraftGuard(!!edit);
  const latest = memory.entries.find((entry) => entry.entryId === edit?.entryId);
  const stale = !!edit && edit.revision !== memory.revision;
  const deleted = !!edit && !edit.isNew && !latest;
  const canApply = !stale || reviewed === memory.revision;
  const begin = (entry?: PanelMemory["entries"][number], remove = false) => {
    setError(undefined);
    setReviewed(undefined);
    setEdit({
      entryId: entry?.entryId ?? crypto.randomUUID(),
      isNew: !entry,
      content: entry?.content ?? "",
      category: entry?.category ?? "general",
      revision: memory.revision,
      remove,
    });
  };
  const labels = categoryLabels(t, memory.categories);
  const categoryOptions = createListCollection({
    items: memory.categories.map((row) => ({ value: row.id, label: labels.get(row.id)! })),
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
                  <Select.ValueText placeholder={t("agents.chooseCategory", "Choose a category")} />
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
            {reviewed === memory.revision ? (
              <>
                {!deleted && (
                  <LazyRichMessage
                    key={memory.revision}
                    defaultState={latest?.content ?? memory.entries.map((entry) => entry.content).join("\n\n")}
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
                    const saved = await readLatest();
                    await refresh();
                    setReviewed(saved);
                  } catch (cause) {
                    setError(errorMessage(cause));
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
            disabled={
              busy ||
              !canApply ||
              deleted ||
              (!edit.remove && (!edit.content.trim() || !categoryOptions.find(edit.category)))
            }
            colorPalette={edit.remove ? "red" : undefined}
            onClick={async () => {
              setBusy(true);
              setError(undefined);
              try {
                const saved = await apply(stale ? reviewed! : edit.revision, entryOperation(edit, latest?.content));
                await refresh();
                setEdit((current) => acknowledgeDraft(current, edit, { revision: saved, isNew: false }));
                setReviewed(undefined);
              } catch (cause) {
                setError(errorMessage(cause));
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
        <Button size="sm" variant="outline" disabled={!!edit} onClick={manage}>
          {t("agents.manageCategories", "Edit categories")}
        </Button>
      </HStack>
      {(edit?.isNew || deleted) && editor}
      {!memory.entries.length && !edit && (
        <EmptyState
          title={t("agents.emptyMemory", "No memory yet")}
          description={t("agents.emptyMemoryDescription", "Save project facts, preferences, and decisions here.")}
        />
      )}
      {groups.map(({ category, entries }) => (
        <Stack key={category.id} as="section" gap="xs">
          <HStack gap="xs">
            <TagSwatch color={category.color} icon={category.icon} />
            <Text as="h3" textStyle="label/M/medium" overflowWrap="anywhere">
              {labels.get(category.id)}
            </Text>
            <Text color="fg.muted" textStyle="label/S/regular">
              {entries.length}
            </Text>
          </HStack>
          <MemoryList>
            {entries.map((entry) =>
              entry.entryId === edit?.entryId ? (
                <Stack key={entry.entryId}>{editor}</Stack>
              ) : (
                <MemoryCard
                  key={entry.entryId}
                  content={entry.content}
                  createdAt={entry.createdAt}
                  editedAt={entry.editedAt}
                  dateTime={dateTime}
                  t={t}
                  disabled={!!edit}
                  onEdit={() => begin(entry)}
                  onDelete={() => begin(entry, true)}
                />
              ),
            )}
          </MemoryList>
        </Stack>
      ))}
    </Stack>
  );
}
