import { Activity } from "@pstdio/ui";
import type { MarkdownEditorSelection } from "@pstdio/ui/rich-text";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { useMarkdownActivity } from "./markdown-activity";

export interface PassageCommentDraft {
  selection: MarkdownEditorSelection;
  body: string;
  key: string;
}
export const MarkdownCommentComposer = (props: {
  draft: PassageCommentDraft;
  onChange(draft: PassageCommentDraft): void;
  onPosted(): void;
  publish: NonNullable<ReturnType<typeof useMarkdownActivity>>["publish"];
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const { draft, onChange, onPosted, publish } = props;
  return (
    <Activity.Composer
      autoFocus
      variant="compact"
      placeholder={translate("writeComment")}
      value={draft.body}
      onChange={(body) => onChange({ ...draft, body, key: crypto.randomUUID() })}
      onSubmit={() => {
        if (!draft.body.trim() || !draft.selection.anchor) return;
        publish({ body: draft.body, key: draft.key, quote: draft.selection.text, anchor: draft.selection.anchor });
        onPosted();
      }}
    />
  );
};
