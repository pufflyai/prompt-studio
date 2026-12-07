import type { ReactNode } from "react";
import "./tag-editor.css";

export interface TagEditorHeadingProps {
  children: ReactNode;
  /** Appends the unsaved-changes marker. */
  hasChanges?: boolean;
}

/**
 * Screen heading for a tag settings panel. The asterisk stays quiet on purpose —
 * the enabled Save button in the same header is the loud signal.
 */
export const TagEditorHeading = (props: TagEditorHeadingProps) => {
  const { children, hasChanges } = props;

  return (
    <div className="pstdio-row" style={{ gap: "var(--pstdio-space-2xs)", minWidth: 0 }}>
      <h2 className="pstdio-tag-settings-heading">{children}</h2>
      {hasChanges ? (
        <span className="pstdio-tag-settings-unsaved" role="img" aria-label="Unsaved changes">
          *
        </span>
      ) : null}
    </div>
  );
};
