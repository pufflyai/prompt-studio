import { Skeleton } from "@pstdio/ui-core/components";
import { Button } from "@ui-sdk/react/button";
import { EmptyState } from "@/components/primitives/empty-state";

interface DeferredDiffLoadProps {
  title: string;
  actionLabel?: string;
  isLoadingDiff: boolean;
  onAction?: () => void;
}

export const DeferredDiffLoad = (props: DeferredDiffLoadProps) => {
  const { title, actionLabel, isLoadingDiff, onAction } = props;

  return (
    <div
      style={{
        backgroundColor: "var(--ui-background)",
        padding: "var(--pstdio-space-xl)",
        borderTop: "1px solid",
        borderColor: "var(--pstdio-border-subtle)",
      }}
    >
      <EmptyState title={title} style={{ paddingBlock: "var(--pstdio-space-sm)" }}>
        {actionLabel ? (
          <Button
            data-size="xs"
            data-variant="outline"
            disabled={isLoadingDiff}
            aria-busy={isLoadingDiff}
            onClick={onAction}
          >
            {isLoadingDiff ? "Loading…" : actionLabel}
          </Button>
        ) : null}
      </EmptyState>
    </div>
  );
};

const loadingDiffContentRows = ["first", "second", "third"] as const;

export const LoadingDiffContent = () => (
  <div className="pstdio-diff-loading" role="status" aria-busy="true" aria-label="Loading diff">
    {loadingDiffContentRows.map((row) => (
      <Skeleton key={row} style={{ height: 20 }} />
    ))}
  </div>
);
