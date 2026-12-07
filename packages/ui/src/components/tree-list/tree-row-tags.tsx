import type { TreeNodeTag } from "@pstdio/sdk/extensions";
import type { ComponentProps, CSSProperties } from "react";
import { getIconComponent } from "../primitives/icon-options";
import { Tooltip } from "../primitives/tooltip";
import "./tree-list.css";

export interface TreeRowTagsProps {
  tags?: TreeNodeTag[];
  /** The trailing count badge stays after the tags. */
  badge?: { label: string; color?: string };
  /** Tags shown before the rest collapse into "+N". */
  maxVisible?: number;
}

const treeTagColors = new Set(["gray", "red", "orange", "yellow", "green", "teal", "blue", "cyan", "purple", "pink"]);

const TreeTagBadge = ({ color, shrink, style, ...props }: ComponentProps<"span"> & { shrink?: boolean }) => {
  const palette = color && treeTagColors.has(color) ? color : "gray";
  return (
    <span
      {...props}
      className="pstdio-tree-tag"
      data-tree-tag-colored={Boolean(color) || undefined}
      data-tree-tag-shrink={shrink || undefined}
      style={
        { "--pstdio-tree-tag-color": color ? `var(--pstdio-tag-${palette})` : undefined, ...style } as CSSProperties
      }
    />
  );
};

// A click on a tag still activates the row.
const TreeRowTag = ({ tag }: { tag: TreeNodeTag }) => {
  const Icon = tag.icon ? getIconComponent(tag.icon) : undefined;
  const badge = (
    <TreeTagBadge color={tag.color} shrink>
      {Icon ? <Icon aria-hidden /> : null}
      <span className="pstdio-tree-tag-label">{tag.label}</span>
    </TreeTagBadge>
  );
  return tag.tooltip ? <Tooltip content={tag.tooltip}>{badge}</Tooltip> : badge;
};

/**
 * Display-only tags for a tree row, before its count badge. Tags beyond `maxVisible` collapse into
 * "+N"; its tooltip lists them for pointer users and hidden text names them for screen readers.
 */
export const TreeRowTags = (props: TreeRowTagsProps) => {
  const { tags = [], badge, maxVisible = 2 } = props;
  if (tags.length === 0 && !badge) return null;
  const visible = tags.slice(0, maxVisible);
  const hidden = tags.slice(maxVisible);

  return (
    <div className="pstdio-row" style={{ gap: "var(--pstdio-space-xs)", minWidth: 0, overflow: "hidden" }}>
      {visible.map((tag) => (
        <TreeRowTag key={tag.id} tag={tag} />
      ))}
      {hidden.length > 0 ? (
        <Tooltip
          content={
            <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
              {hidden.map((tag) => (
                <span key={tag.id}>{tag.label}</span>
              ))}
            </div>
          }
        >
          <TreeTagBadge>
            <span aria-hidden="true">+{hidden.length}</span>
            <span className="pstdio-tree-tag-hidden">{hidden.map((tag) => tag.label).join(", ")}</span>
          </TreeTagBadge>
        </Tooltip>
      ) : null}
      {badge ? <TreeTagBadge color={badge.color ?? "gray"}>{badge.label}</TreeTagBadge> : null}
    </div>
  );
};
