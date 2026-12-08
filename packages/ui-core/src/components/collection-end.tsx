/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { useEffect, useEffectEvent, useRef } from "react";

const endBoundary = css({ position: "relative" });
const endMarker = css({
  position: "absolute",
  insetInlineStart: 0,
  insetBlockEnd: 0,
  width: "var(--pstdio-space-xs)",
  blockSize: "var(--pstdio-row-height)",
  pointerEvents: "none",
});

export const CollectionEnd = ({
  count,
  loading,
  onLoadMore,
  loadingLabel,
}: {
  count: number;
  loading: boolean;
  onLoadMore?: () => void;
  loadingLabel: string;
}) => {
  const marker = useRef<HTMLDivElement>(null);
  const canLoad = Boolean(onLoadMore);
  const loadMore = useEffectEvent(() => onLoadMore?.());

  // biome-ignore lint/correctness/useExhaustiveDependencies: New rows must rearm observation when the next sentinel stays visible.
  useEffect(() => {
    const target = marker.current;
    const root = target?.closest('[data-slot="scroll-area-viewport"]');
    if (!target || !root || loading || !canLoad) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        loadMore();
      },
      { root, rootMargin: "0px 0px 80px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [canLoad, count, loading]);

  return (
    <div css={endBoundary}>
      <div ref={marker} css={endMarker} aria-hidden="true" />
      {loading && <div role="status">{loadingLabel}</div>}
    </div>
  );
};
