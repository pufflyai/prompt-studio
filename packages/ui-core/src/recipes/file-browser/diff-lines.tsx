/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { diffLines } from "diff";
import { WorkbenchToolbar } from "../workbench/surfaces";
import type { FileBrowserEntry } from "./file-entry";

type Kind = "context" | "added" | "removed";
export interface DiffLine {
  kind: Kind;
  text: string;
  oldNumber?: number;
  newNumber?: number;
}

export const fileDiff = (file: Pick<FileBrowserEntry, "baseline" | "text">) => {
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

export const DiffRow = ({ line, side }: { line?: DiffLine; side?: "old" | "new" }) => (
  <div data-kind={line?.kind} css={lineStyle}>
    <span aria-hidden="true">{side === "old" ? line?.oldNumber : (line?.newNumber ?? line?.oldNumber)}</span>
    <span aria-hidden="true">{line && linePrefix[line.kind]}</span>
    <code>
      {line?.kind === "added" && <span data-slot="visually-hidden">Added line {line.newNumber}: </span>}
      {line?.kind === "removed" && <span data-slot="visually-hidden">Removed line {line.oldNumber}: </span>}
      {line?.text || " "}
    </code>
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

export const SideBySideDiff = ({ lines }: { lines: readonly DiffLine[] }) => (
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
