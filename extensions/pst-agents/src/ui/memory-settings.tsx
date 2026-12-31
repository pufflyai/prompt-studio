import { Button, createListCollection, Field, HStack, Select, Stack, Text } from "@chakra-ui/react";
import { EmptyState, LazyRichMessage } from "@pstdio/ui";
import { LazyMarkdownEditor } from "@pstdio/ui/lazy-markdown-editor";
import { useState } from "react";
import type { MemoryOperation } from "../memory";

import { categoryLabels } from "./category-labels";
import { AddMemory, DeleteMemoryPrompt } from "./memory-card";
import { MemoryCategoryEditor } from "./memory-category-editor";
import { MemoryDialog } from "./memory-dialog";
import { MemoryDisplayMenu, useMemoryDisplay } from "./memory-display-menu";
import { entryOperation, type MemoryDraft } from "./memory-draft";
import { MemoryGroups } from "./memory-groups";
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
      preferences={client.preferences}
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
  preferences?: Client["preferences"];
  refresh(): Promise<void>;
  readLatest(): Promise<string>;
  apply(expectedRevision: string, operation: MemoryOperation): Promise<string>;
}

function memoryTitle(edit: MemoryDraft, t: ScreenProps["t"]) {
  if (edit.remove) return t("agents.deleteMemory", "Delete memory");
  if (edit.isNew) return t("agents.addMemory", "Add memory");
  return t("agents.editMemory", "Edit memory");
}

function SavedMemory({
  memory,
  latest,
  deleted,
  selectedCategory,
  t,
}: {
  memory: PanelMemory;
  latest?: PanelMemory["entries"][number];
  deleted: boolean;
  selectedCategory: string;
  t: ScreenProps["t"];
}) {
  if (deleted)
    return <Text>{t("agents.memoryDeleted", "This entry was removed. It cannot be overwritten by this draft.")}</Text>;
  const savedCategory = latest?.category ?? "general";
  return (
    <>
      {latest && selectedCategory !== savedCategory && (
        <Text>
          {t("agents.savedCategory", "Saved category: {{name}}", {
            name: categoryLabels(t, memory.categories).get(savedCategory) ?? "",
          })}
        </Text>
      )}
      <LazyRichMessage
        key={memory.revision}
        defaultState={latest?.content ?? memory.entries.map((entry) => entry.content).join("\n\n")}
        fullWidth
      />
    </>
  );
}

export function MemoryPanel({ memory, t, locale, refresh, apply, readLatest, preferences }: PanelProps) {
  const [managing, setManaging] = useState(false);
  const { display, change, failed } = useMemoryDisplay(preferences);
  const [edit, setEdit] = useState<MemoryDraft>();
  const [reviewed, setReviewed] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  useDraftGuard(!!edit);
  const latest = memory.entries.find((entry) => entry.entryId === edit?.entryId);
  const selectedCategory = edit?.category ?? latest?.category ?? "general";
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
      category: entry ? undefined : "general",
      revision: memory.revision,
      remove,
    });
  };
  const labels = categoryLabels(t, memory.categories);
  const categoryOptions = createListCollection({
    items: memory.categories.map((row) => ({ value: row.id, label: labels.get(row.id)! })),
  });
  const editor = edit && (
    <MemoryDialog
      title={memoryTitle(edit, t)}
      busy={busy}
      close={() => setEdit(undefined)}
      footer={
        <HStack flexWrap="wrap">
          <Button
            size="sm"
            disabled={
              busy ||
              !canApply ||
              deleted ||
              (!edit.remove && (!edit.content.trim() || !categoryOptions.find(selectedCategory)))
            }
            colorPalette={edit.remove ? "red" : undefined}
            onClick={async () => {
              setBusy(true);
              setError(undefined);
              try {
                const operation = entryOperation(edit, latest);
                if (!operation) {
                  setEdit(undefined);
                  return;
                }
                const saved = await apply(stale ? reviewed! : edit.revision, operation);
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
      }
    >
      <Stack gap="md">
        {edit.remove ? (
          <DeleteMemoryPrompt t={t} content={edit.content} />
        ) : (
          <Stack gap="sm">
            <Select.Root
              positioning={{ strategy: "fixed", hideWhenDetached: true }}
              size="sm"
              collection={categoryOptions}
              value={[selectedCategory]}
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
              <SavedMemory
                memory={memory}
                latest={latest}
                deleted={deleted}
                selectedCategory={selectedCategory}
                t={t}
              />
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
      </Stack>
    </MemoryDialog>
  );
  return (
    <Stack gap="md">
      <HStack flexWrap="wrap">
        <AddMemory t={t} onClick={() => begin()} />
        <Button size="sm" variant="outline" onClick={() => setManaging(true)}>
          {t("agents.manageCategories", "Edit categories")}
        </Button>
        <MemoryDisplayMenu t={t} display={display} change={change} />
      </HStack>
      {failed && (
        <Text role="alert" color="fg.error">
          {t("agents.displayFailed", "Display preferences are unavailable. Changes apply to this view only.")}
        </Text>
      )}
      {memory.entries.length ? (
        <MemoryGroups memory={memory} t={t} display={display} locale={locale} begin={begin} />
      ) : (
        <EmptyState
          title={t("agents.emptyMemory", "No memory yet")}
          description={t("agents.emptyMemoryDescription", "Save project facts, preferences, and decisions here.")}
        />
      )}
      {editor}
      {managing && (
        <MemoryCategoryEditor
          t={t}
          categories={memory.categories}
          used={new Set(memory.entries.map((entry) => entry.category ?? "general"))}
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
      )}
    </Stack>
  );
}
