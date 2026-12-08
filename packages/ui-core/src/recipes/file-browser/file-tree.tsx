/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Input } from "@ui-sdk/react/input";
import { Resizable, ResizableHandle, ResizablePanel } from "@ui-sdk/react/resizable";
import {
  Tree,
  TreeGroup,
  TreeItem,
  type TreeItemData,
  TreeItemIndicator,
  TreeItemLabel,
  treeFromPaths,
} from "@ui-sdk/react/tree";
import { ChevronDown, FileText, Folder, Search } from "lucide-react";
import { type ReactNode, useState } from "react";
import { EmptyState } from "../../components/feedback";

import { WorkbenchScroll, WorkbenchToolbar } from "../workbench/surfaces";

const columns = css({
  minInlineSize: 0,
  minBlockSize: 0,
  blockSize: "100%",
  '& > [data-slot="resizable-panel"]': { padding: 0, overflow: "clip" },
  '& > [data-slot="resizable-handle"]': {
    inlineSize: "var(--pstdio-border-width)",
    border: 0,
    borderRadius: 0,
    background: "var(--pstdio-border-subtle)",
    "&:hover, &:focus-visible": { background: "var(--ui-ring)" },
  },
});

export const FileBrowserLayout = ({
  browser,
  children,
  side,
  label,
}: {
  browser?: ReactNode;
  children: ReactNode;
  side: "left" | "right";
  label: string;
}) => {
  const content = (
    <ResizablePanel key="content" minSize="52%">
      {children}
    </ResizablePanel>
  );
  const panel = (
    <ResizablePanel key="browser" minSize="22%">
      {browser}
    </ResizablePanel>
  );
  if (!browser) return <div css={{ blockSize: "100%", minBlockSize: 0 }}>{children}</div>;
  return (
    <Resizable
      aria-label={label}
      orientation="horizontal"
      defaultLayout={side === "left" ? [28, 72] : [72, 28]}
      css={columns}
    >
      {side === "left" ? panel : content}
      <ResizableHandle aria-label={`Resize ${label}`} />
      {side === "left" ? content : panel}
    </Resizable>
  );
};

const browserShape = css({
  display: "grid",
  gridTemplateRows: "auto minmax(0, 1fr)",
  blockSize: "100%",
  minInlineSize: 0,
  minBlockSize: 0,
  background: "var(--pstdio-sidebar-background)",
  '& [data-slot="tree"]': { background: "transparent", border: 0, borderRadius: 0 },
  '& [data-slot="tree-label"]': { minInlineSize: 0, display: "flex", alignItems: "center" },
});

interface FileBrowserTreeProps {
  paths: readonly string[];
  label: string;
  searchLabel: string;
  query: string;
  onQueryChange: (value: string) => void;
  selected: string | null;
  onSelect: (path: string) => void;
  flat?: boolean;
  fileStatus?: (path: string) => ReactNode;
}

const fileName = (path: string) => path.split("/").at(-1) ?? path;
const folders = (items: readonly TreeItemData[]): string[] =>
  items.flatMap((item) => (item.children ? [item.value, ...folders(item.children)] : []));

export const FileBrowserTree = (props: FileBrowserTreeProps) => {
  const { paths, label, searchLabel, query, onQueryChange, selected, onSelect, flat, fileStatus } = props;
  const [expanded, setExpanded] = useState<string[]>(() => folders(treeFromPaths(paths)));
  const matches = paths.filter((path) => path.toLowerCase().includes(query.trim().toLowerCase()));
  const items = flat ? matches.map((path) => ({ value: path, label: fileName(path) })) : treeFromPaths(matches);
  const render = (node: TreeItemData) => (
    <TreeItem key={node.value} value={node.value} label={node.label} aria-label={node.label}>
      <TreeItemLabel>
        {node.children ? (
          <>
            <TreeItemIndicator>
              <ChevronDown aria-hidden="true" />
            </TreeItemIndicator>
            <Folder aria-hidden="true" />
          </>
        ) : (
          <FileText aria-hidden="true" />
        )}
        <span css={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={node.value}>
          {flat ? node.value : node.label}
        </span>
        {!node.children && fileStatus?.(node.value)}
      </TreeItemLabel>
      {node.children && <TreeGroup>{node.children.map(render)}</TreeGroup>}
    </TreeItem>
  );
  return (
    <section aria-label={`${label} browser`} css={browserShape}>
      <WorkbenchToolbar bordered>
        <Search aria-hidden="true" />
        <Input
          type="search"
          aria-label={searchLabel}
          placeholder={searchLabel}
          value={query}
          onChange={(event) => {
            const value = event.target.value;
            onQueryChange(value);
            if (value.trim()) setExpanded(folders(treeFromPaths(paths)));
          }}
          css={{ flex: 1, minInlineSize: 0 }}
        />
      </WorkbenchToolbar>
      <WorkbenchScroll label={label}>
        {items.length > 0 ? (
          <Tree
            aria-label={label}
            className="pstdio-tree"
            data-flat
            items={items}
            value={selected}
            expanded={expanded}
            onExpandedChange={setExpanded}
            onValueChange={(path) => {
              if (path && matches.includes(path)) onSelect(path);
            }}
          >
            {items.map(render)}
          </Tree>
        ) : (
          <EmptyState>{query.trim() ? "No matching files" : `No ${label.toLowerCase()}`}</EmptyState>
        )}
      </WorkbenchScroll>
    </section>
  );
};
