/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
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
import { ChevronDown, FileText, Folder } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { EmptyState } from "../../components/feedback";
import { SearchField } from "../../components/search-field";

import { WorkbenchScroll, WorkbenchToolbar } from "../workbench/surfaces";
import { ancestorDirectories, fileName, isWithinPath, relocateFilePath } from "./file-path";
import { MovableFileTree } from "./movable-file-tree";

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
  background: "var(--pstdio-workbench-content-background, var(--pstdio-sidebar-background))",
  "& .pstdio-search-field": { flex: 1, minInlineSize: 0 },
  '& [data-slot="tree"]': { background: "transparent", border: 0, borderRadius: 0 },
  '& [data-slot="tree-label"]': { minInlineSize: 0, display: "flex", alignItems: "center" },
});

interface FileBrowserTreeProps {
  paths: readonly string[];
  directories?: readonly string[];
  label: string;
  searchLabel: string;
  query: string;
  onQueryChange: (value: string) => void;
  selected: string | null;
  onSelect: (path: string) => void;
  onMove?: (path: string, destination: string) => void;
  flat?: boolean;
  fileStatus?: (path: string) => ReactNode;
}

const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const sortedTree = (items: readonly TreeItemData[]): TreeItemData[] =>
  [...items]
    .sort((a, b) => names.compare(a.label, b.label) || a.label.localeCompare(b.label))
    .map((item) => (item.children ? { ...item, children: sortedTree(item.children) } : item));
const folders = (items: readonly TreeItemData[]): string[] =>
  items.flatMap((item) => (item.children ? [item.value, ...folders(item.children)] : []));

const expansionAfterMove = (expanded: readonly string[], source: string, destination: string) => [
  ...new Set([
    ...expanded.map((path) => relocateFilePath(path, source, destination)),
    ...ancestorDirectories(destination),
  ]),
];

export const FileBrowserTree = (props: FileBrowserTreeProps) => {
  const {
    paths,
    directories = [],
    label,
    searchLabel,
    query,
    onQueryChange,
    selected,
    onSelect,
    onMove,
    flat,
    fileStatus,
  } = props;
  const directoryEntries = directories.map((folder) => `${folder}/`);
  const [expanded, setExpanded] = useState<string[]>(() => folders(treeFromPaths([...paths, ...directoryEntries])));
  const [searchExpansion, setSearchExpansion] = useState<{ query: string; folders: string[] }>();
  const normalizedQuery = query.trim().toLowerCase();
  const search = useRef<HTMLInputElement>(null);
  const focusSearchAfter = useRef<string>(null);
  useLayoutEffect(() => {
    const destination = focusSearchAfter.current;
    if (
      !destination ||
      (!paths.includes(destination) &&
        !directories.includes(destination) &&
        !paths.some((path) => path.startsWith(`${destination}/`)))
    )
      return;
    focusSearchAfter.current = null;
    search.current?.focus({ preventScroll: true });
  }, [paths, directories]);
  const matches = paths.filter((path) => path.toLowerCase().includes(normalizedQuery));
  const matchingDirectories = directoryEntries.filter((path) => path.toLowerCase().includes(normalizedQuery));
  const items = sortedTree(
    flat
      ? matches.map((path) => ({ value: path, label: fileName(path) }))
      : treeFromPaths([...matches, ...matchingDirectories]),
  );
  const matchingFolders = searchExpansion?.query === normalizedQuery ? searchExpansion.folders : folders(items);
  const visibleFolders = normalizedQuery ? matchingFolders : expanded;
  const changeExpansion = (next: string[]) => {
    if (normalizedQuery) setSearchExpansion({ query: normalizedQuery, folders: next });
    else setExpanded(next);
  };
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
        <SearchField
          label={searchLabel}
          inputRef={search}
          value={query}
          onChange={(value) => {
            setSearchExpansion(undefined);
            onQueryChange(value);
          }}
        />
      </WorkbenchToolbar>
      <WorkbenchScroll label={label}>
        {onMove && !flat && items.length > 0 && (
          <MovableFileTree
            paths={paths}
            directories={directories}
            fileStatus={fileStatus}
            items={items}
            label={label}
            selected={selected}
            expanded={visibleFolders}
            onExpandedChange={changeExpansion}
            onSelect={onSelect}
            onMove={(source, destination) => {
              setExpanded((current) => expansionAfterMove(current, source, destination));
              if (normalizedQuery) {
                setSearchExpansion({
                  query: normalizedQuery,
                  folders: expansionAfterMove(visibleFolders, source, destination),
                });
                const visible = [
                  destination,
                  ...[...matches, ...matchingDirectories]
                    .filter((path) => isWithinPath(path, source))
                    .map((path) => relocateFilePath(path, source, destination)),
                ].some((path) => path.toLowerCase().includes(normalizedQuery));
                if (!visible) focusSearchAfter.current = destination;
              }
              onMove(source, destination);
            }}
          />
        )}
        {(!onMove || flat) && items.length > 0 && (
          <Tree
            aria-label={label}
            className="pstdio-tree"
            data-flat
            items={items}
            value={selected}
            expanded={visibleFolders}
            onExpandedChange={changeExpansion}
            onValueChange={(path) => {
              if (path && matches.includes(path)) onSelect(path);
            }}
          >
            {items.map(render)}
          </Tree>
        )}
        {items.length === 0 && (
          <EmptyState>{query.trim() ? "No matching files" : `No ${label.toLowerCase()}`}</EmptyState>
        )}
      </WorkbenchScroll>
    </section>
  );
};
