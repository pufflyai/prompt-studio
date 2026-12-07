import { Skeleton } from "@pstdio/ui-core/components";
import { documentPadding } from "./markdown-editor-presentation";
import "./theme/markdown-editor-presentation.css";

interface MarkdownEditorSkeletonProps {
  fullWidth?: boolean;
  padding?: string;
}

export const MarkdownEditorSkeleton = (props: MarkdownEditorSkeletonProps = {}) => {
  const { fullWidth = false, padding } = props;
  return (
    <div
      style={{ width: "100%", minWidth: 0, padding: documentPadding(padding) }}
      role="status"
      aria-label="Loading document"
    >
      <div className="pstdio-markdown-skeleton pstdio-markdown-document-width" data-full-width={fullWidth || undefined}>
        <Skeleton className="pstdio-markdown-skeleton-title" />
        {[4, 3].map((lines) => (
          <div className="pstdio-markdown-skeleton-lines" key={lines}>
            {Array.from({ length: lines }, (_, index) => (
              <Skeleton key={index} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};
