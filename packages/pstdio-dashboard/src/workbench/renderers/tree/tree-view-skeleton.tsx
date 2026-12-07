import { Skeleton } from "@pstdio/ui-core/components";

const TREE_SKELETON_WIDTHS = ["70%", "50%", "82%", "60%", "44%", "76%"];

interface TreeViewSkeletonProps {
  rows?: number;
  /** Announces the placeholder while loading; without it the rows are decorative. */
  label?: string;
}

/** Placeholder rows while navigation entries load. */
export const TreeViewSkeleton = (props: TreeViewSkeletonProps) => {
  const { rows = TREE_SKELETON_WIDTHS.length, label } = props;
  return (
    <div
      className="dashboard-stack"
      style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-md) var(--pstdio-space-lg)" }}
      {...(label ? { role: "status", "aria-label": label } : { "aria-hidden": true })}
    >
      {TREE_SKELETON_WIDTHS.slice(0, rows).map((width, index) => (
        <Skeleton
          key={`${width}-${index}`}
          style={{ width: width, height: "calc(var(--ui-spacing) * 4)", borderRadius: "var(--ui-radius)" }}
        />
      ))}
    </div>
  );
};
