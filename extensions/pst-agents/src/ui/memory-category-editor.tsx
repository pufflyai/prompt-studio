import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { TagEditor, type TagEditorValue } from "@pstdio/ui";
import { useState } from "react";
import { categoryColors, defaultCategories, type MemoryCategory } from "../memory-categories";
import { errorMessage } from "./model";
import { ErrorMessage, type Translate, useDraftGuard } from "./shared";

export function categoryLabel(t: Translate, category: MemoryCategory) {
  const labels: Record<string, string> = {
    general: t("agents.memoryGeneral", "General"),
    project: t("agents.memoryProject", "Project facts"),
    preferences: t("agents.memoryPreferences", "Preferences"),
    workflow: t("agents.memoryWorkflow", "Workflow"),
    decisions: t("agents.memoryDecisions", "Decisions"),
  };
  return defaultCategories.some((c) => c.id === category.id && c.name === category.name)
    ? labels[category.id]!
    : category.name;
}

interface Props {
  categories: MemoryCategory[];
  used: Set<string>;
  revision: string;
  t: Translate;
  save(revision: string, categories: MemoryCategory[]): Promise<void>;
  close(): void;
}

export function MemoryCategoryEditor({ categories, used, revision, t, save, close }: Props) {
  const [original] = useState(() => ({ revision, categories }));
  const [draft, setDraft] = useState<TagEditorValue[]>(() =>
    categories.map((category, sortOrder) => ({
      ...category,
      sortOrder,
      name: categoryLabel(t, category),
      isDefault: category.id === "general" || used.has(category.id),
    })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const stale = revision !== original.revision;
  const rows = draft.map(({ id, name, color, icon }) => {
    const prior = original.categories.find((row) => row.id === id);
    const savedName = prior && categoryLabel(t, prior) === name ? prior.name : name;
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
    <Stack gap="sm">
      <TagEditor
        title={t("agents.memoryCategories", "Categories")}
        description={t(
          "agents.categoryHelp",
          "Drag to reorder groups. The default category and categories with memories cannot be deleted.",
        )}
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
      <ErrorMessage error={error} t={t} />
      <HStack flexWrap="wrap">
        <Button
          size="sm"
          disabled={busy || !!issue || !dirty}
          onClick={async () => {
            setBusy(true);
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
    </Stack>
  );
}
