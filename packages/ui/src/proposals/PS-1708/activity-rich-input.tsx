import { useState } from "react";
import { LazyMarkdownEditor } from "../../components/rich-text/lazy-markdown-editor";
import { ReferenceMenuPlugin } from "./reference-menu-plugin";

interface ActivityRichInputProps {
  value: string;
  autoFocus?: boolean;
  disabled: boolean;
  placeholder: string;
  onChange: (value: string) => void;
  onSubmit?: (value: string) => void;
}

export const ActivityRichInput = ({
  value,
  autoFocus,
  disabled,
  placeholder,
  onChange,
  onSubmit,
}: ActivityRichInputProps) => {
  const [editor, setEditor] = useState({ value, key: 0, submitted: false, refocus: false });
  // Preserve selection while the parent echoes edits; remount only for external
  // draft replacement (for example, clearing a successfully submitted comment).
  // A draft cleared after an Enter submission keeps focus for the next comment.
  if (value !== editor.value)
    setEditor({ value, key: editor.key + 1, submitted: editor.submitted && value !== "", refocus: editor.submitted });
  return (
    <LazyMarkdownEditor
      ariaLabel={placeholder}
      autoFocus={autoFocus || editor.refocus}
      key={editor.key}
      defaultState={value}
      isEditable={!disabled}
      fullWidth
      scrollable={false}
      padding="0"
      placeholder={placeholder}
      plugins={<ReferenceMenuPlugin />}
      onSubmit={
        onSubmit &&
        ((markdown) => {
          setEditor((current) => ({ ...current, submitted: true }));
          onSubmit(markdown);
        })
      }
      onChange={(next) => {
        setEditor({ ...editor, value: next, submitted: false });
        onChange(next);
      }}
    />
  );
};
