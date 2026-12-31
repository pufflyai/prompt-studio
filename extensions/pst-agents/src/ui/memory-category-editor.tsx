import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { TagEditor, type TagEditorValue } from "@pstdio/ui";
import { useState } from "react";
import { categoryColors, type MemoryCategory } from "../memory-categories";
import { categoryLabels } from "./category-labels";
import { MemoryDialog } from "./memory-dialog";
import { errorMessage } from "./model";
import { ErrorMessage, type Translate, useDraftGuard } from "./shared";

interface Props {
  categories: MemoryCategory[];
  used: Set<string>;
  revision: string;
  t: Translate;
  save(revision: string, categories: MemoryCategory[]): Promise<void>;
  close(): void;
}

export function MemoryCategoryEditor({ categories, used, revision, t, save, close }: Props) {
  const [original] = useState(() => ({ revision, categories, labels: categoryLabels(t, categories) }));
  const [draft, setDraft] = useState<TagEditorValue[]>(() =>
    categories.map((category, sortOrder) => ({
      ...category,
      sortOrder,
      name: original.labels.get(category.id)!,
      isDefault: category.id === "general" || used.has(category.id),
    })),
  );
  const [editorKey, resetEditor] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const stale = revision !== original.revision;
  const rows = draft.map(({ id, name, color, icon }) => {
    const prior = original.categories.find((row) => row.id === id);
    const savedName = prior && original.labels.get(id) === name ? prior.name : name;
    return {
      id,
      name: savedName,
      color: categoryColors.find((value) => value === color) ?? "blue",
      icon: icon ?? null,
    };
  });
  const dirty =
    rows.length !== original.categories.length ||
    rows.some((row, index) => {
      const prior = original.categories[index];
      return (
        !prior || row.id !== prior.id || row.name !== prior.name || row.icon !== prior.icon || row.color !== prior.color
      );
    });
  const distinct = (names: string[]) =>
    new Set(names.map((name) => name.toLowerCase().normalize())).size === names.length;
  useDraftGuard(dirty);
  let issue: string | undefined;
  if (stale)
    issue = t("agents.categoriesChanged", "Memory changed. Cancel and reopen categories to see the latest version.");
  else if (!distinct(draft.map((row) => row.name)) || !distinct(rows.map((row) => row.name)))
    issue = t("agents.categoryDuplicate", "Use a different name for each category.");
  else if (rows.some((row) => row.name.length > 64) || rows.length > 64)
    issue = t("agents.categoryLimit", "Use up to 64 categories with names of up to 64 characters.");
  return (
    <MemoryDialog
      title={t("agents.manageCategories", "Edit categories")}
      busy={busy}
      close={close}
      onEscapeKeyDown={(event) => {
        if (!(event.target instanceof HTMLInputElement) || !event.target.matches('[data-scope="editable"]')) return;
        // The dialog handles Escape before Editable. Remount only the inline editor with the committed draft.
        event.preventDefault();
        setDraft((rows) => rows.map((row) => ({ ...row, isNew: false })));
        resetEditor((key) => key + 1);
      }}
      footer={
        <HStack flexWrap="wrap">
          <Button
            size="sm"
            disabled={busy || !!issue || !dirty}
            onClick={async () => {
              setBusy(true);
              setError(undefined);
              try {
                await save(original.revision, rows);
                close();
              } catch (cause) {
                setError(errorMessage(cause));
                setBusy(false);
              }
            }}
          >
            {t("agents.saveCategories", "Save categories")}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={close}>
            {t("agents.cancel", "Cancel")}
          </Button>
        </HStack>
      }
    >
      <Stack gap="sm">
        <Text textStyle="paragraph/S/regular" color="fg.muted">
          {t(
            "agents.categoryHelp",
            "Drag to reorder groups. The default category and categories with memories cannot be deleted.",
          )}
        </Text>
        <TagEditor
          key={editorKey}
          framed
          values={draft}
          isSaving={busy}
          onValuesChange={(values) =>
            setDraft(values.map((value) => ({ ...value, isNew: !draft.some((row) => row.id === value.id) })))
          }
          addLabel={t("agents.addCategory", "Add category")}
          addName={t("agents.newCategory", "New category")}
          defaultAddIcon="bookmark"
          colorOptions={categoryColors}
          deleteButtonText={t("agents.deleteCategory", "Delete category")}
          deleteHeadline={t("agents.confirmCategory", "Delete category?")}
          deleteNotificationText={(value) =>
            t("agents.categoryRemoval", "This will remove the empty category “{{name}}”.", { name: value.name })
          }
        />
        {issue && (
          <Text role="alert" color="fg.error">
            {issue}
          </Text>
        )}
        <ErrorMessage persistent error={error} t={t} />
      </Stack>
    </MemoryDialog>
  );
}
