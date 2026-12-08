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
import { SlidersHorizontal } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { Alert, EmptyState } from "../../components/feedback";
import { Badge, stack } from "../../components/layout";

import { ToolbarSpacer, WorkbenchScroll, WorkbenchToolbar } from "../workbench/surfaces";
import { type DiffLine, DiffRow, fileDiff, SideBySideDiff } from "./diff-lines";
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
const inlineLineCount = (contents: DiffContents) =>
  [contents.baseline, contents.text].reduce((total, text) => total + (text?.split("\n").length ?? 0), 0);
const needsConfirmation = ({ kind, additions, deletions }: DiffBrowserFile) =>
  kind === "generated" || (additions ?? 0) + (deletions ?? 0) > lineLimit;

const diffBody = css({
  display: "grid",
  gridTemplateRows: "auto minmax(0, 1fr)",
  blockSize: "100%",
  minInlineSize: 0,
  minBlockSize: 0,
});
const DiffDetails = ({
  file,
  split,
  loadDiff,
  inlineLines,
}: {
  file: DiffBrowserFile;
  split: boolean;
  loadDiff?: LoadDiff;
  inlineLines?: DiffLine[];
}) => {
  const [optedIn, setOptedIn] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<DiffContents>();
  const [error, setError] = useState<string>();
  const requiresOptIn = needsConfirmation(file);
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
  if (!optedIn && (requiresOptIn || (contents && inlineLineCount(contents) > lineLimit * 2))) {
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
  const lines = inlineLines ?? fileDiff(contents);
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
  const inlineLines =
    active &&
    !active.kind &&
    !needsConfirmation(active) &&
    inlineLineCount(active) > 0 &&
    inlineLineCount(active) <= lineLimit * 2
      ? fileDiff(active)
      : undefined;
  const additions = active?.additions ?? inlineLines?.filter(({ kind }) => kind === "added").length;
  const deletions = active?.deletions ?? inlineLines?.filter(({ kind }) => kind === "removed").length;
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
              {additions !== undefined && (
                <span title={`${additions} lines added`} css={{ color: "var(--pstdio-fg-success)" }}>
                  +{additions}
                </span>
              )}
              {deletions !== undefined && (
                <span title={`${deletions} lines removed`} css={{ color: "var(--pstdio-fg-error)" }}>
                  −{deletions}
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
              inlineLines={inlineLines}
            />
          ) : (
            <EmptyState>{needle ? "No matching changes" : "No workspace changes"}</EmptyState>
          )}
        </WorkbenchScroll>
      </div>
    </FileBrowserLayout>
  );
};
