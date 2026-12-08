/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Button } from "@ui-sdk/react/button";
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
import { useEffect, useEffectEvent, useState } from "react";
import { Alert, EmptyState } from "../../components/feedback";
import { Badge, stack } from "../../components/layout";

import { ToolbarSpacer, WorkbenchScroll, WorkbenchToolbar } from "../workbench/surfaces";
import type { FileBrowserEntry } from "./file-entry";
import { FileBrowserLayout, FileBrowserTree } from "./file-tree";

export type FileChange = "Added" | "Deleted" | "Modified";

export interface DiffBrowserFile extends FileBrowserEntry {
  change?: FileChange;
  kind?: "binary" | "generated";
  additions?: number;
  deletions?: number;
  revision?: string;
}

type DiffContents = Pick<FileBrowserEntry, "baseline" | "text">;
type LoadDiff = (file: DiffBrowserFile, signal: AbortSignal) => Promise<DiffContents>;

const lineLimit = 1000;

const fileChange = (file: DiffBrowserFile): FileChange => {
  if (file.change) return file.change;
  if (file.baseline === undefined) return "Added";
  return file.text === undefined ? "Deleted" : "Modified";
};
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
  return lines;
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

const DiffDetails = ({ file, split, loadDiff }: { file: DiffBrowserFile; split: boolean; loadDiff?: LoadDiff }) => {
  const [optedIn, setOptedIn] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<DiffContents>();
  const [error, setError] = useState<string>();
  const requiresOptIn = file.kind === "generated" || (file.additions ?? 0) + (file.deletions ?? 0) > lineLimit;
  const needsLoad = Boolean(loadDiff) && file.baseline === undefined && file.text === undefined;
  const enabled = needsLoad && file.kind !== "binary" && (!requiresOptIn || optedIn);
  const request = useEffectEvent((signal: AbortSignal) => loadDiff?.(file, signal));

  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry explicitly invalidates the current request.
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void Promise.resolve()
      .then(() => request(controller.signal))
      .then((contents) => {
        if (!controller.signal.aborted) setLoaded(contents);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : "Could not load the changes.");
      });
    return () => controller.abort();
  }, [enabled, attempt]);

  if (file.kind === "binary") return <EmptyState>Binary file changed</EmptyState>;
  const contents = needsLoad ? loaded : file;
  const sourceLineCount = contents
    ? [contents.baseline, contents.text].reduce((total, text) => total + (text?.split("\n").length ?? 0), 0)
    : 0;
  if (!optedIn && (requiresOptIn || sourceLineCount > lineLimit * 2)) {
    return (
      <EmptyState>
        <span>{file.kind === "generated" ? "Generated file changed" : "Large file change"}</span>
        <Button onClick={() => setOptedIn(true)}>Show changes</Button>
      </EmptyState>
    );
  }
  if (error)
    return (
      <Alert
        role="alert"
        tone="error"
        end={
          <Button
            onClick={() => {
              setError(undefined);
              setAttempt((value) => value + 1);
            }}
          >
            Retry
          </Button>
        }
      >
        {error}
      </Alert>
    );
  if (!contents)
    return (
      <div css={stack} role="status">
        Loading changes…
      </div>
    );
  const lines = fileDiff({ ...contents, path: file.path });
  return (
    <section aria-label={`Diff for ${file.path}`}>
      {split ? <SideBySideDiff lines={lines} /> : lines.map((line, index) => <DiffRow key={index} line={line} />)}
    </section>
  );
};

export interface DiffBrowserProps {
  files: readonly DiffBrowserFile[];
  selected: string;
  onSelect: (path: string) => void;
  loadDiff?: LoadDiff;
}

export const DiffBrowser = ({ files, selected, onSelect, loadDiff }: DiffBrowserProps) => {
  const [query, setQuery] = useState("");
  const [showFiles, setShowFiles] = useState(true);
  const [layout, setLayout] = useState("unified");
  const [fileLayout, setFileLayout] = useState("tree");
  const changes = files.filter(({ baseline, text, change }) => Boolean(change) || baseline !== text);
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
              const file = changes.find((file) => file.path === path);
              const change = file && fileChange(file);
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
              <Badge tone="outline">{fileChange(active)}</Badge>
              {active.additions !== undefined && (
                <span title={`${active.additions} lines added`} css={{ color: "var(--pstdio-fg-success)" }}>
                  +{active.additions}
                </span>
              )}
              {active.deletions !== undefined && (
                <span title={`${active.deletions} lines removed`} css={{ color: "var(--pstdio-fg-error)" }}>
                  −{active.deletions}
                </span>
              )}
            </>
          )}
        </WorkbenchToolbar>
        <WorkbenchScroll label="Workspace changes">
          {active ? (
            <DiffDetails
              key={JSON.stringify([active.path, active.revision])}
              file={active}
              split={layout === "split"}
              loadDiff={loadDiff}
            />
          ) : (
            <EmptyState>{needle ? "No matching changes" : "No workspace changes"}</EmptyState>
          )}
        </WorkbenchScroll>
      </div>
    </FileBrowserLayout>
  );
};
