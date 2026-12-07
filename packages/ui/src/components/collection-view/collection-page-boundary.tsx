import { type ReactNode, useEffect, useEffectEvent, useRef } from "react";

interface CollectionPageBoundaryProps {
  loading?: boolean;
  placeholder: ReactNode;
  onLoadMore?: () => void;
  reservePlaceholderSpace?: boolean;
  loadingLabel?: string;
}

export const CollectionPageBoundary = (props: CollectionPageBoundaryProps) => {
  const { loading, onLoadMore, placeholder, reservePlaceholderSpace, loadingLabel = "Loading more items" } = props;
  const boundary = useRef<HTMLDivElement>(null);
  const canLoadMore = Boolean(onLoadMore);
  const loadMore = useEffectEvent(() => onLoadMore?.());

  useEffect(() => {
    if (!boundary.current || loading || !canLoadMore) return;
    // The implicit root accounts for clipping by both the column and the horizontally scrolling board.
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadMore();
    });
    observer.observe(boundary.current);
    return () => observer.disconnect();
  }, [canLoadMore, loading]);

  return (
    <div
      style={{ position: "relative", minHeight: 1 }}
      {...(loading ? { role: "status", "aria-label": loadingLabel } : {})}
    >
      <div
        ref={boundary}
        aria-hidden="true"
        style={{
          position: "absolute",
          insetInline: 0,
          bottom: reservePlaceholderSpace ? "100%" : 0,
          height: 64,
          pointerEvents: "none",
        }}
      />
      {(loading || reservePlaceholderSpace) && (
        <div aria-hidden="true" style={{ visibility: loading ? undefined : "hidden" }}>
          {placeholder}
        </div>
      )}
    </div>
  );
};
