import { Button } from "@ui-sdk/react/button";
import { LoaderCircle } from "lucide-react";
import { useEffect, useRef } from "react";
import "./tree-list.css";

export interface TreeListPagination {
  loading?: boolean;
  error?: string;
  loadMore(): void;
}

/** The virtualizer also mounts overscan rows; fetch only once this boundary enters the visible viewport. */
export const TreeListPageBoundary = (props: { pagination: TreeListPagination }) => {
  const { pagination } = props;
  const boundary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!boundary.current || pagination.loading || pagination.error) return;
    const root = boundary.current.closest(
      '[data-slot="scroll-area-viewport"], [data-scope="scroll-area"][data-part="viewport"]',
    );
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting && entry.intersectionRatio > 0)) pagination.loadMore();
      },
      { root, rootMargin: "0px 0px 64px 0px" },
    );
    observer.observe(boundary.current);
    return () => observer.disconnect();
  }, [pagination]);
  return (
    <div ref={boundary} className="pstdio-tree-page-boundary" role="status" aria-live="polite">
      {pagination.loading ? (
        <LoaderCircle className="pstdio-tree-page-spinner" role="img" aria-label="Loading more items" />
      ) : null}
      {pagination.error ? (
        <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)" }}>
          <span className="pstdio-tree-page-error">{pagination.error}</span>
          <Button data-variant="ghost" data-size="xs" onClick={pagination.loadMore}>
            Retry
          </Button>
        </div>
      ) : null}
    </div>
  );
};
