/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/react/tree";
import { ChevronDown } from "lucide-react";
import { type ComponentProps, cloneElement, type ReactNode } from "react";
import { TreeNameInput } from "../../components/tree-name-input";
import { TreeRowMenu } from "../../components/tree-row-menu";
import { type TreeFlowOptions, useTreeFlow } from "./use-tree-flow";

export interface NavigationItem {
  value: string;
  label: string;
  icon?: ReactNode;
  trailing?: ReactNode;
  editing?: ComponentProps<typeof TreeNameInput>;
  children?: readonly NavigationItem[];
  actions?: ComponentProps<typeof TreeRowMenu>["actions"];
}

interface LevelProps {
  items: readonly NavigationItem[];
  reorderable: boolean;
  groupStarts?: readonly number[];
  onReorder?: (order: readonly string[], parent?: string) => void;
  resolveDropItem?: TreeFlowOptions["resolveDropItem"];
}

const treeStyle = css({
  '&[data-navigation-drop="end"]': { paddingBlockEnd: "var(--pstdio-tree-row-height)" },
  '& [data-navigation-drop="inside"] > [data-slot="tree-label"]': {
    backgroundColor: "var(--pstdio-surface-selected)",
    boxShadow: "inset 0 0 0 var(--pstdio-focus-width) var(--pstdio-drop)",
  },
  '& [data-navigation-drop="before"]': { paddingBlockStart: "var(--pstdio-tree-row-height)" },
  '& [data-navigation-drop="after"]': { paddingBlockEnd: "var(--pstdio-tree-row-height)" },
  "& [data-navigation-group-start]": { marginBlockStart: "var(--pstdio-space-lg)" },
  "& [data-navigation-value] > [data-slot=tree-label]": { cursor: "pointer" },
  "& [data-navigation-item] > [data-slot=tree-label]": { touchAction: "pan-y" },
  "& [data-navigation-editing] > [data-slot=tree-label]": {
    cursor: "default",
    blockSize: "auto",
    minBlockSize: "var(--pstdio-tree-row-height)",
    paddingBlock: "var(--pstdio-space-2xs)",
  },
  "& [data-navigation-dragging]": { opacity: 0.3 },
  "& [data-navigation-departing]": { blockSize: 0, minBlockSize: 0, overflow: "clip" },
  "&:has([data-navigation-dragging]), &:has([data-navigation-dragging]) [data-navigation-value] > [data-slot=tree-label]":
    {
      cursor: "grabbing",
    },
  "& [data-navigation-trailing]": { marginInlineStart: "auto" },
  "& [data-navigation-label-text]": { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
});

const TreeRows = ({
  items,
  reorderable,
  groupStarts,
  flow,
  onReorder,
  resolveDropItem,
}: LevelProps & { flow: ReturnType<typeof useTreeFlow> }) => {
  const entries = new Map(items.map((item) => [item.value, item]));
  return flow.order.map((value, index) => {
    const item = entries.get(value);
    if (!item) return null;
    const { label, icon, trailing, editing, children, actions } = item;
    const trigger = (
      <TreeItem
        key={value}
        value={value}
        label={label}
        branch={Boolean(children)}
        data-navigation-value={value}
        data-navigation-editing={Boolean(editing) || undefined}
        data-navigation-group-start={groupStarts?.includes(index) || undefined}
        {...flow.itemProps(value)}
        aria-keyshortcuts={
          [actions?.length && "Shift+F10 ContextMenu", reorderable && "Alt+ArrowUp Alt+ArrowDown"]
            .filter(Boolean)
            .join(" ") || undefined
        }
      />
    );
    const content = (
      <>
        <TreeItemLabel>
          {children && (
            <TreeItemIndicator>
              <ChevronDown aria-hidden="true" />
            </TreeItemIndicator>
          )}
          {icon}
          {editing ? <TreeNameInput {...editing} /> : <span data-navigation-label-text="">{label}</span>}
          {trailing && <span data-navigation-trailing="">{trailing}</span>}
        </TreeItemLabel>
        {children && (
          <NavigationBranch
            parent={value}
            items={children}
            reorderable={reorderable}
            onReorder={onReorder}
            resolveDropItem={resolveDropItem}
          />
        )}
      </>
    );
    return actions?.length ? (
      <TreeRowMenu key={value} render={trigger} actions={actions}>
        {content}
      </TreeRowMenu>
    ) : (
      cloneElement(trigger, {}, content)
    );
  });
};

const useLevel = (items: readonly NavigationItem[], reorderable: boolean, options: TreeFlowOptions) =>
  useTreeFlow(
    items.map(({ value }) => value),
    (value) => items.find((item) => item.value === value)?.label ?? value,
    reorderable || Boolean(options.resolveDropItem),
    { ...options, reorderSiblings: reorderable },
  );

const hasItem = (items: readonly NavigationItem[], value: string): boolean =>
  items.some((item) => item.value === value || (item.children && hasItem(item.children, value)));

const NavigationBranch = ({
  items,
  reorderable,
  parent,
  onReorder,
  resolveDropItem,
}: LevelProps & { parent: string }) => {
  const flow = useLevel(items, reorderable, {
    onReorder: onReorder && ((order) => onReorder(order, parent)),
    resolveDropItem,
  });
  return (
    <TreeGroup ref={flow.list}>
      <TreeRows
        items={items}
        reorderable={reorderable}
        flow={flow}
        onReorder={onReorder}
        resolveDropItem={resolveDropItem}
      />
      <span role="status" data-slot="visually-hidden">
        {flow.announcement}
      </span>
    </TreeGroup>
  );
};

export interface NavigationTreeProps extends Omit<LevelProps, "reorderable"> {
  label: string;
  value?: string | null;
  expanded?: string[];
  onExpandedChange?: (expanded: string[]) => void;
  onSelect: (value: string) => void;
  reorderable?: boolean;
  flat?: boolean;
}

export const NavigationTree = ({
  items,
  label,
  value,
  expanded,
  onExpandedChange,
  onSelect,
  reorderable = false,
  flat,
  groupStarts,
  onReorder,
  resolveDropItem,
}: NavigationTreeProps) => {
  const flow = useLevel(items, reorderable, { onReorder, resolveDropItem });
  return (
    <>
      <Tree
        ref={flow.list}
        aria-label={label}
        className="pstdio-tree"
        data-flat={flat || undefined}
        data-section=""
        css={treeStyle}
        value={value && hasItem(items, value) ? value : null}
        expanded={expanded}
        onExpandedChange={onExpandedChange}
        onAction={onSelect}
      >
        <TreeRows
          items={items}
          reorderable={reorderable}
          flow={flow}
          groupStarts={groupStarts}
          onReorder={onReorder}
          resolveDropItem={resolveDropItem}
        />
      </Tree>
      <span role="status" data-slot="visually-hidden">
        {flow.announcement}
      </span>
    </>
  );
};
