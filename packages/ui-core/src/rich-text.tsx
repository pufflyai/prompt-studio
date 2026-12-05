import type { RichTextBehavior } from "./recipes/rich-text/behaviors";
import { RichEditorSurface } from "./recipes/rich-text/editor-surface";

export type { RichTextBehavior } from "./recipes/rich-text/behaviors";
export {
  createResourceReferenceBehavior,
  createSlashCommandBehavior,
  type RichTextResource,
  type RichTextResourceSearch,
  slashCommandBehavior,
} from "./recipes/rich-text/insert-behaviors";
export { MarkdownView } from "./rich-text-view";
export interface RichTextEditorProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  behaviors?: readonly RichTextBehavior[];
  focusOutline?: boolean;
}

export const RichTextEditor = ({
  value,
  onChange,
  label = "Rich text",
  behaviors = [],
  focusOutline = false,
}: RichTextEditorProps) => {
  return (
    <RichEditorSurface
      focusOutline={focusOutline}
      label={label}
      value={value}
      onChange={onChange}
      behaviors={behaviors}
    />
  );
};
