/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { diffLines } from "diff";
import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "../../components/feedback";
import { Badge } from "../../components/layout";

import { ToolbarSpacer, WorkbenchScroll, WorkbenchToolbar } from "../workbench/surfaces";
import type { FileBrowserEntry } from "./file-entry";
import { FileBrowserLayout, FileBrowserTree } from "./file-tree";

type Change = "Added" | "Deleted" | "Modified";
type Kind = "context" | "added" | "removed";
interface DiffLine {
  kind: Kind;
  text: string;
  oldNumber?: number;
  newNumber?: number;
}

const fileDiff = (file: FileBrowserEntry) => {
  let oldNumber = 0;
  let newNumber = 0;
  const lines = diffLines(file.baseline ?? "", file.text ?? "").flatMap((chunk) => {
    const existing: Kind = chunk.removed ? "removed" : "context";
    const kind: Kind = chunk.added ? "added" : existing;
    return chunk.value
      .replace(/\n$/, "")
      .split("\n")
      .map(
        (text): DiffLine => ({
          kind,
          text,
          oldNumber: chunk.added ? undefined : ++oldNumber,
          newNumber: chunk.removed ? undefined : ++newNumber,
        }),
      );
  });
  const existing: Change = file.text === undefined ? "Deleted" : "Modified";
  const change: Change = file.baseline === undefined ? "Added" : existing;
  const additions = lines.filter(({ kind }) => kind === "added").length;
  const deletions = lines.filter(({ kind }) => kind === "removed").length;
  return { path: file.path, change, lines, additions, deletions };
};

const diffBody = css({
  display: "grid",
  gridTemplateRows: "auto minmax(0, 1fr)",
  blockSize: "100%",
  minInlineSize: 0,
  minBlockSize: 0,
});
const lineStyle = css({
  display: "grid",
  gridTemplateColumns: "minmax(3ch, max-content) 2ch minmax(0, 1fr)",
  gap: "var(--pstdio-space-xs)",
  paddingInline: "var(--pstdio-space-sm)",
  fontFamily: "var(--ui-font-mono)",
  fontSize: "var(--pstdio-font-small)",
  minBlockSize: "1.5em",
  "&[data-kind=added]": { background: "var(--pstdio-bg-success)", color: "var(--pstdio-fg-success)" },
  "&[data-kind=removed]": { background: "var(--pstdio-bg-error)", color: "var(--pstdio-fg-error)" },
  "& > code": {
    color: "inherit",
    fontSize: "inherit",
    padding: 0,
    background: "transparent",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },
  "& > span:first-of-type": { color: "var(--ui-muted-foreground)", textAlign: "end", userSelect: "none" },
});

const linePrefix = { context: " ", added: "+", removed: "−" };

const DiffRow = ({ line, side }: { line?: DiffLine; side?: "old" | "new" }) => (
  <div data-kind={line?.kind} css={lineStyle}>
    <span aria-hidden="true">{side === "old" ? line?.oldNumber : (line?.newNumber ?? line?.oldNumber)}</span>
    <span aria-hidden="true">{line && linePrefix[line.kind]}</span>
    <code>{line?.text || " "}</code>
  </div>
);

const compareRows = (lines: readonly DiffLine[]) => {
  const rows: { old?: DiffLine; modified?: DiffLine }[] = [];
  let removed: DiffLine[] = [];
  let added: DiffLine[] = [];
  const appendChange = () => {
    for (let index = 0; index < Math.max(removed.length, added.length); index++) {
      rows.push({ old: removed[index], modified: added[index] });
    }
    removed = [];
    added = [];
  };
  for (const line of lines) {
    if (line.kind === "removed") removed.push(line);
    else if (line.kind === "added") added.push(line);
    else {
      appendChange();
      rows.push({ old: line, modified: line });
    }
  }
  appendChange();
  return rows;
};

const comparison = css({
  inlineSize: "100%",
  borderCollapse: "collapse",
  tableLayout: "fixed",
  "& :is(th, td)": { padding: 0, textAlign: "start", verticalAlign: "top" },
  "& :is(th, td) + :is(th, td)": { borderInlineStart: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)" },
});

const SideBySideDiff = ({ lines }: { lines: readonly DiffLine[] }) => (
  <table aria-label="Side-by-side diff" css={comparison}>
    <thead>
      <tr>
        <th scope="col">
          <WorkbenchToolbar bordered>Original file</WorkbenchToolbar>
        </th>
        <th scope="col">
          <WorkbenchToolbar bordered>Modified file</WorkbenchToolbar>
        </th>
      </tr>
    </thead>
    <tbody>
      {compareRows(lines).map(({ old, modified }, index) => (
        <tr key={index}>
          <td>
            <DiffRow line={old} side="old" />
          </td>
          <td>
            <DiffRow line={modified} side="new" />
          </td>
        </tr>
      ))}
    </tbody>
  </table>
);

interface DiffBrowserProps {
  files: readonly FileBrowserEntry[];
  selected: string;
  onSelect: (path: string) => void;
}

export const DiffBrowser = ({ files, selected, onSelect }: DiffBrowserProps) => {
  const [query, setQuery] = useState("");
  const [showFiles, setShowFiles] = useState(true);
  const [layout, setLayout] = useState("unified");
  const [fileLayout, setFileLayout] = useState("tree");
  const changes = files.filter(({ baseline, text }) => baseline !== text).map(fileDiff);
  const needle = query.trim().toLowerCase();
  const matches = changes.filter(({ path }) => path.toLowerCase().includes(needle));
  const active = matches.find(({ path }) => path === selected) ?? matches[0];
  return (
    <FileBrowserLayout
      label="changed files browser"
      side="right"
      browser={
        showFiles && (
          <FileBrowserTree
            paths={changes.map(({ path }) => path)}
            label="Changed files"
            searchLabel="Search changed files"
            selected={active?.path ?? null}
            onSelect={onSelect}
            query={query}
            onQueryChange={setQuery}
            flat={fileLayout === "list"}
            fileStatus={(path) => {
              const change = changes.find((file) => file.path === path)?.change;
              return (
                change && (
                  <Badge tone="outline" aria-label={change} css={{ marginInlineStart: "auto" }}>
                    {change[0]}
                  </Badge>
                )
              );
            }}
          />
        )
      }
    >
      <div css={diffBody}>
        <WorkbenchToolbar bordered>
          <Menu>
            <MenuTrigger aria-label="Diff options" className="pstdio-action-quiet" data-size="xs">
              <SlidersHorizontal aria-hidden="true" />
            </MenuTrigger>
            <MenuContent>
              <MenuCheckboxItem value="show-files" checked={showFiles} onCheckedChange={setShowFiles}>
                Show changed files
              </MenuCheckboxItem>
              <MenuSeparator />
              <MenuRadioGroup aria-label="File browser layout" value={fileLayout} onValueChange={setFileLayout}>
                <MenuRadioItem value="tree" closeOnSelect>
                  File tree
                </MenuRadioItem>
                <MenuRadioItem value="list" closeOnSelect>
                  File list
                </MenuRadioItem>
              </MenuRadioGroup>
              <MenuSeparator />
              <MenuRadioGroup aria-label="Diff layout" value={layout} onValueChange={setLayout}>
                <MenuRadioItem value="unified" closeOnSelect>
                  Unified
                </MenuRadioItem>
                <MenuRadioItem value="split" closeOnSelect>
                  Side by side
                </MenuRadioItem>
              </MenuRadioGroup>
            </MenuContent>
          </Menu>
          {active && (
            <code title={active.path} css={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {active.path}
            </code>
          )}
          <ToolbarSpacer />
          {active && (
            <>
              <Badge tone="outline">{active.change}</Badge>
              <span title={`${active.additions} lines added`} css={{ color: "var(--pstdio-fg-success)" }}>
                +{active.additions}
              </span>
              <span title={`${active.deletions} lines removed`} css={{ color: "var(--pstdio-fg-error)" }}>
                −{active.deletions}
              </span>
            </>
          )}
        </WorkbenchToolbar>
        <WorkbenchScroll label="Workspace changes">
          {active ? (
            <section aria-label={`Diff for ${active.path}`}>
              {layout === "split" ? (
                <SideBySideDiff lines={active.lines} />
              ) : (
                active.lines.map((line, index) => <DiffRow key={index} line={line} />)
              )}
            </section>
          ) : (
            <EmptyState>{needle ? "No matching changes" : "No workspace changes"}</EmptyState>
          )}
        </WorkbenchScroll>
      </div>
    </FileBrowserLayout>
  );
};
