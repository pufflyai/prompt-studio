import { TagEditor as CoreTagEditor, type TagEditorValue as CoreTagEditorValue } from "@pstdio/ui-core/components";
import { optionColors, optionIcons } from "@/components/primitives/icon-options";
import { useUiPortalContainer } from "@/utils/ui-scope";
import type { TagEditorProps } from "./tag-editor.types";
import "./tag-editor.css";

export const TagEditor = (props: TagEditorProps) => {
  const {
    values,
    onValuesChange,
    onDeleteValue,
    onSetDefault,
    colorOptions = optionColors,
    iconOptions = optionIcons,
    actionOptions,
    defaultAddColor = "blue",
    defaultAddIcon = null,
    defaultValueLabel,
    deleteHeadline = "Delete tag?",
    deleteButtonText = "Delete tag",
    deleteNotificationText = (value) => `This will delete "${value.name}".`,
    isSaving,
    showIcons = true,
    showDefault,
    framed = false,
    showColumnHeaders = false,
    ...editor
  } = props;
  const container = useUiPortalContainer();
  const original = new Map(values.map((value) => [value.id, value]));
  const emptyIcon = iconOptions.find(({ value }) => value === null);
  const addSortOrder = values.length ? Math.max(...values.map((value) => value.sortOrder)) + 1 : 0;

  const applyValues = (next: CoreTagEditorValue[]) => {
    const reordered = next.length === values.length && next.some((value, index) => value.id !== values[index].id);
    onValuesChange(
      next.map((value, index) => {
        const previous = original.get(value.id);
        return {
          ...previous,
          ...value,
          sortOrder: reordered ? index : (previous?.sortOrder ?? addSortOrder),
          ...(previous ? {} : { isNew: true }),
        };
      }),
    );
  };

  return (
    <CoreTagEditor
      {...editor}
      values={values}
      className="pstdio-tag-settings-editor"
      framed={framed}
      showColumnHeaders={showColumnHeaders}
      disabled={isSaving}
      container={container}
      onValuesChange={applyValues}
      initiallyEditingId={values.find((value) => value.isNew)?.id}
      colors={colorOptions.map((id) => ({ id, label: id, color: `var(--pstdio-tag-${id})` }))}
      icons={
        showIcons
          ? iconOptions.flatMap(({ value, label, icon: Icon }) => (value ? [{ id: value, label, icon: <Icon /> }] : []))
          : undefined
      }
      emptyIcon={emptyIcon && { label: emptyIcon.label, icon: <emptyIcon.icon /> }}
      actions={actionOptions?.map(({ value, ...action }) => ({ id: value, ...action }))}
      defaultValue={
        showDefault
          ? {
              id: values.find((value) => value.isDefault)?.id ?? null,
              label: defaultValueLabel,
              onChange: (id) => {
                const value = original.get(id);
                if (value) onSetDefault?.(value);
              },
            }
          : undefined
      }
      createValue={(name) => ({
        id: `new-${crypto.randomUUID()}`,
        name,
        color: defaultAddColor,
        icon: defaultAddIcon,
      })}
      onDeleteValue={
        onDeleteValue &&
        (({ id }) => {
          const value = original.get(id);
          if (value) onDeleteValue(value);
        })
      }
      deleteTitle={deleteHeadline}
      deleteLabel={deleteButtonText}
      deleteDescription={(value) => deleteNotificationText(original.get(value.id) ?? { ...value, sortOrder: 0 })}
    />
  );
};
