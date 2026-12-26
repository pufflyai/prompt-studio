import { expect, test } from "bun:test";
import { Column, composeView, defineComponentView, Row } from "./index";

test("the same source can back different JSX layouts without leaking React into the callback or the wire", () => {
  const query = () => ({ rows: [] });
  const source = { query, initialPageSize: 20 };
  const board = defineComponentView({
    id: "board",
    title: "Board",
    source,
    presentation: composeView(
      "kanban",
      ({ toolbar, content, dialog }) => (
        <>
          {content}
          {toolbar}
          {dialog}
        </>
      ),
      ({ heading, title, properties }) => (
        <Column>
          <Row>
            {title}
            {heading}
          </Row>
          {properties}
        </Column>
      ),
    ),
  });
  const list = defineComponentView({
    id: "list",
    title: "List",
    source,
    presentation: composeView("resourceList", ({ toolbar, content, dialog }) => (
      <>
        {toolbar}
        {content}
        {dialog}
      </>
    )),
  });
  expect(board.body.query).toBe(query);
  expect(list.body.query).toBe(query);
  expect(source).toEqual({ query, initialPageSize: 20 });
  expect(board.body).not.toHaveProperty("presentation");
  expect(JSON.parse(JSON.stringify(board.presentation))).toEqual({
    kind: "kanban",
    layout: ["content", "toolbar", "dialog"],
    card: [{ direction: "column", children: [{ direction: "row", children: ["title", "heading"] }, "properties"] }],
  });
});

test("reject missing and duplicated slots, DOM nodes and injected event handlers", () => {
  expect(() => composeView("chat", ({ composer }) => composer)).toThrow("exactly once");
  expect(() =>
    composeView("file", ({ header, editor }) => (
      <>
        {header}
        {editor}
        {editor}
      </>
    )),
  ).toThrow("exactly once");
  expect(() =>
    composeView("chat", ({ transcript, composer }) => (
      <button type="button" onClick={() => {}}>
        {transcript}
        {composer}
      </button>
    )),
  ).toThrow("Unsupported");
});
