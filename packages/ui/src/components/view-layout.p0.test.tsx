import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import type { ViewNode, ViewPresentation } from "@pstdio/sdk/extensions";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "@/theme";
import { ChatPanel } from "./chat-ui/components/chat-panel";
import { DataTable } from "./data-table/data-table";
import { Board } from "./kanban-renderer";
import { ListRow } from "./list-row/list-row";
import { ViewComposition, ViewLayout } from "./view-layout";

const row = (...children: ViewNode[]): ViewNode => ({ direction: "row", children });
const column = (...children: ViewNode[]): ViewNode => ({ direction: "column", children });

/** The declared styles of every element around `marker`, outermost first. */
const stylesAround = (view: ReactNode, marker: string, presentation?: ViewPresentation) => {
  const html = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ViewComposition value={presentation}>{view}</ViewComposition>
    </ChakraProvider>,
  );
  const rules = new Map<string, string>();
  for (const [, name, css] of html.matchAll(/\.(css-[\w-]+)\{([^}]*)\}/g))
    rules.set(name, (rules.get(name) ?? "") + css);
  const markup = html.replace(/<style[^>]*>.*?<\/style>/gs, "");
  const open: string[] = [];
  expect(markup).toContain(marker);
  for (const [tag, close] of markup.slice(0, markup.indexOf(marker)).matchAll(/<(\/?)[a-z][^>]*(?:>|$)/g)) {
    if (close) open.pop();
    else if (!/\/>$|^<(input|br|img|hr|col)\b/.test(tag))
      open.push(rules.get(tag.match(/css-[\w-]+/)?.[0] ?? "") ?? "");
  }
  return open;
};

/** The items of a row that cannot become narrower than their contents. */
const rigidRowItems = (styles: string[]) =>
  styles.filter(
    (css, index) =>
      styles[index - 1]?.includes("display:flex;") &&
      styles[index - 1]?.includes("flex-direction:row;") &&
      (!/min-width:(0|50%);|overflow:hidden;/.test(css) || /flex:none;|flex-shrink:0;/.test(css)),
  );

test("a board or table beside its toolbar keeps its own horizontal scrolling", () => {
  const board = (
    <Board
      storageKey="row-layout"
      rows={[{ id: "1", title: "Card", attributes: { status: "todo" } }]}
      attributes={[
        {
          id: "status",
          label: "Status",
          groupable: true,
          type: { kind: "enum", options: [{ value: "todo", label: "Todo" }] },
        },
      ]}
      defaultSettings={{ viewMode: "board", columnGrouping: "status", rowGrouping: "none", displayProperties: [] }}
    />
  );
  const layout = [row("toolbar", "content")];
  const boardStyles = stylesAround(board, "board-column-todo", { kind: "kanban", layout: [...layout, "dialog"] });
  expect(rigidRowItems(boardStyles)).toEqual([]);

  const editMode = {
    columns: [{ id: "Name", label: "Name", alignment: null }],
    onDataChange: () => {},
    onColumnsChange: () => {},
  };
  for (const table of [
    <DataTable key="read" data={[{ Name: "Alex" }]} />,
    <DataTable key="edit" data={[{ Name: "Alex" }]} editMode={editMode} />,
  ]) {
    const tableStyles = stylesAround(table, "<table", { kind: "dataTable", layout: [...layout, "pagination"] });
    expect(rigidRowItems(tableStyles)).toEqual([]);
  }
});

test("a toolbar beside only the pagination takes the spare width of its row", () => {
  const toolbarStyles = (layout: ViewNode[]) =>
    stylesAround(
      <ViewLayout name="dataTable" parts={{ toolbar: <i>bar</i>, content: <main />, pagination: <b>pages</b> }} />,
      "bar",
      { kind: "dataTable", layout },
    ).filter((css) => /flex:1/.test(css));
  expect(toolbarStyles([row("toolbar", "pagination"), "content"])).toHaveLength(1);
  // Beside the table the toolbar is a side rail, so only the row itself grows.
  expect(toolbarStyles([row("toolbar", "content"), "pagination"])).toHaveLength(1);
});

test("a toolbar draws its border on the side of the content", () => {
  const borders = (layout: ViewNode[]) =>
    stylesAround(<Board storageKey="border" rows={[]} attributes={[]} />, 'aria-label="Filter', {
      kind: "kanban",
      layout,
    })
      .map((css) => css.match(/border-(top|bottom)-width:1px/)?.[1])
      .filter(Boolean);
  expect(borders(["toolbar", "content", "dialog"])).toEqual(["bottom"]);
  expect(borders(["content", "toolbar", "dialog"])).toEqual(["top"]);
  expect(borders([column("content", row("toolbar")), "dialog"])).toEqual(["top"]);
});

test("the transcript and composer stay visible beside each other, including inside nested columns", () => {
  const chat = (
    <ChatPanel messages={[]} emptyStateTitle="No messages" emptyStateDescription="" chatInputPlaceholder="Message" />
  );
  for (const parts of [
    ["transcript", "composer"],
    [column("transcript"), "composer"],
    ["transcript", column("composer")],
  ]) {
    const presentation: ViewPresentation = { kind: "chat", layout: [row(...parts)] };
    const transcriptItem = stylesAround(chat, "No messages", presentation)[2];
    const composer = stylesAround(chat, "data-workbench-composer", presentation);
    expect(transcriptItem).toContain("min-width:50%;");
    expect(rigidRowItems(composer)).toEqual([]);
    // Its width containment would otherwise make a surrounding column zero pixels wide.
    expect(composer.at(-1)).toContain("contain-intrinsic-inline-size:");
  }
});

test("grouped action labels can shrink to an ellipsis", () => {
  for (const group of [row("label", "icon"), row(row("icon", "label")), column("label", "icon")]) {
    const styles = stylesAround(
      <ListRow label="Open document" icon={<svg />} actionLayout={[group]} />,
      "Open document",
    );
    expect(rigidRowItems(styles)).toEqual([]);
  }
});

test("a grouped terminal message fills the panel", () => {
  const [group] = stylesAround(
    <ViewLayout name="terminal" parts={{ unavailable: "No terminal", session: null }} />,
    "No terminal",
    { kind: "terminal", layout: [row("unavailable"), "session"] },
  );
  expect(group).toContain("flex:1;");
});
