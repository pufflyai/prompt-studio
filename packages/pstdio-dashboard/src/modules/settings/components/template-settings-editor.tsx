import { AlertMessage, DeleteConfirmationModal, SettingsContentSkeleton } from "@pstdio/ui";
import { CodeEditor } from "@pstdio/ui/diff";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { SettingsHeaderContent, useSettingsChanges } from "../../../workbench/shell/settings/settings-page-context";
import type { ProjectTemplateAsset } from "../data/template-provider-api";
import { useTemplateEditor } from "../data/use-templates";

interface TemplateSettingsEditorProps {
  template: ProjectTemplateAsset;
  onDeleted: () => void;
}

// Per-template editor for the Templates collection. The component is keyed by
// template id at the call site, so local edit state resets per template.
export const TemplateSettingsEditor = (props: TemplateSettingsEditorProps) => {
  const query = useTemplateEditor(props.template);
  return (
    <TemplateEditorForm
      key={JSON.stringify([query.scope, props.template.projectId, props.template.id])}
      {...props}
      query={query}
    />
  );
};

const TemplateEditorForm = (props: TemplateSettingsEditorProps & { query: ReturnType<typeof useTemplateEditor> }) => {
  const { template, onDeleted, query } = props;
  const { data, isLoading, pending, deleting, deleted } = query;
  const [draft, setDraft] = useState<string>();
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);

  const projected = !deleting && typeof pending?.intent === "string" ? pending.intent : data?.content;
  const content = draft ?? projected ?? "";
  const working = Boolean(pending && pending.status !== "unknown" && pending.status !== "unconfirmed");
  const deleteUnconfirmed = deleting && !working;
  const [deleteError, setDeleteError] = useState<string>();

  useEffect(() => {
    if (deleted && !pending) onDeleted();
  }, [deleted, pending, onDeleted]);
  const save = async () => {
    await query.save(content);
    setDraft((previous) => (previous === content ? undefined : previous));
  };

  useSettingsChanges({
    dirty: Boolean(data) && draft !== undefined && draft !== data?.content,
    saving: working,
    disabled: !data || Boolean(pending),
    onSave: save,
    onReset: () => setDraft(undefined),
  });
  const remove = async () => {
    setDeleteError(undefined);
    try {
      await query.remove(draft);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Could not delete template.");
      throw error;
    }
  };

  return (
    <div className="dashboard-stack" style={{ gap: 0, height: "100%", minHeight: 0, position: "relative" }}>
      <SettingsHeaderContent>
        <SdkButton
          data-size="sm"
          data-variant="ghost"
          aria-label="Delete template"
          disabled={isLoading || !data || pending !== undefined}
          onClick={() => setIsDeleteOpen(true)}
          style={{ color: "var(--ui-destructive)" }}
        >
          <Trash2 />
        </SdkButton>
      </SettingsHeaderContent>
      {isLoading ? (
        <SettingsContentSkeleton />
      ) : (
        <div style={{ flex: "1", minHeight: 0, minWidth: 0 }}>
          <CodeEditor
            language="markdown"
            fileName={`${template.name}.md`}
            code={content}
            onChange={setDraft}
            isEditable={Boolean(data) && !working}
            showLineNumbers
          />
        </div>
      )}

      <DeleteConfirmationModal
        open={isDeleteOpen}
        onClose={() => setIsDeleteOpen(false)}
        onDelete={remove}
        confirmDisabled={pending !== undefined}
        headline="Delete template"
        notificationText={`This permanently deletes "${template.title}". Reset changes cannot restore a deleted template.`}
        buttonText="Delete template"
      >
        {deleteUnconfirmed ? (
          <AlertMessage status="warning">Template deletion could not be confirmed. See System activity.</AlertMessage>
        ) : (
          deleteError && <AlertMessage status="error">{deleteError}</AlertMessage>
        )}
      </DeleteConfirmationModal>
    </div>
  );
};
