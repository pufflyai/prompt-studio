import { expect, test } from "bun:test";
import type { ReactNode } from "react";
import { defineCommand, defineExtension, defineView, workbenchResourceKinds } from "../index";
import {
  Action,
  Activity,
  Column,
  Filters,
  Include,
  Live,
  NavigationAction,
  Panel,
  renderGroup,
  renderTreeRow,
  renderView,
  Section,
  Spacer,
  TreeAction,
  Views,
} from "./index";

const open = defineCommand({ id: "open", title: "Open", async run() {} });
const editor = defineView({ id: "editor", title: "Editor", body: { kind: "terminal", session: async () => ({}) } });
const info = defineView({ id: "info", title: "Info", body: { kind: "terminal", session: async () => ({}) } });
test("rich content travels with its view and leaves commands and data alone", () => {
  const view = renderView(editor, (body) => (
    <>
      {body}
      <Action subject={workbenchResourceKinds.workspace} command={open.ref}>
        {({ icon, label }) => (
          <Column>
            {label}
            {icon}
          </Column>
        )}
      </Action>
      <Panel id="details" view={info.ref} side="right" />
    </>
  ));
  const extension = defineExtension({ commands: [open], views: [view, info] });
  expect(extension.commands[0]).toBe(open);
  expect(view.body).toBe(editor.body);
  expect(view.ref).toBe(editor.ref);
  expect(view.content.map((x) => x.kind)).toEqual(["body", "action", "panel"]);
  expect(view.content[1]).toMatchObject({ layout: [{ direction: "column", children: ["label", "icon"] }] });
  expect(extension).not.toHaveProperty("surface");
  expect(open).not.toHaveProperty("menus");
});
test("a collection's views and filters share the row with its actions", () => {
  const view = renderView(editor, (body) => (
    <>
      <Filters />
      <Views />
      <Spacer />
      <Action subject="view" variant="primary" command={open.ref} />
      {body}
    </>
  ));
  expect(view.content.map((x) => x.kind)).toEqual(["filters", "views", "spacer", "action", "body"]);
  expect(view.content[3]).toMatchObject({ variant: "primary" });
});
test("a view places its resource's Activity under the body, once", () => {
  const view = renderView(editor, (body) => (
    <>
      {body}
      <Activity />
    </>
  ));
  expect(view.content.map((x) => x.kind)).toEqual(["body", "activity"]);
  expect(() => renderView(view, (body) => <>{[body, <Activity key="again" />]}</>)).toThrow("one Activity");
});
test("a view includes another view under its body", () => {
  const view = renderView(editor, (body) => (
    <>
      {body}
      <Include view={{ kind: "view", id: "links" }} />
    </>
  ));
  expect(view.content).toEqual([{ kind: "body" }, { kind: "include", view: { kind: "view", id: "links" } }]);
});
test("content must compose exactly one body and cannot inject DOM", () => {
  expect(() => renderView(editor, () => null)).toThrow();
  expect(() =>
    renderView(editor, (body) => (
      <>
        {body}
        {body}
      </>
    )),
  ).toThrow();
  expect(() => renderView(editor, (body) => <main>{body}</main>)).toThrow();
});

test("live children are part of the view and can read a resource without any tab", async () => {
  const source = renderView(editor, (body) => (
    <>
      <Live>
        {(_, { renderer }) => (
          <Section id="links">
            <NavigationAction id="open" label={renderer.resource?.id ?? "no resource"} />
          </Section>
        )}
      </Live>
      {body}
    </>
  ));
  const view = renderView(source, (body) => (
    <>
      {body}
      <Panel id="next" side="right" view={info.ref} />
    </>
  ));
  expect(view.content.map((child) => child.kind)).toEqual(["live", "body", "panel"]);
  const live = view.content.find((child) => child.kind === "live");
  const snapshot = await live?.query?.({} as never, {
    renderer: { rendererId: "editor", resource: { type: "note", id: "clicked" } },
  });
  expect(snapshot?.content[0].rows[0].label).toBe("clicked");
  expect(snapshot).not.toHaveProperty("menu");
});

test("row controls keep their own command context and group controls require a target", () => {
  const row = renderTreeRow(<TreeAction id="open" label="Open" command={open.ref} params={{ fileId: "clicked" }} />);
  expect(row.contextMenuActions).toEqual([
    { id: "open", label: "Open", command: open.ref, params: { fileId: "clicked" } },
  ]);
  const action = { kind: "command", target: { command: open.ref } } as const;
  const group = renderGroup(<NavigationAction id="open" label="Open" disabled action={action} />);
  expect(group.contextMenuActions).toEqual([{ id: "open", label: "Open", disabled: true, action }]);
  expect(() => renderGroup(<NavigationAction id="empty" label="No target" />)).toThrow("navigation target");
});

test("group controls reject a color or selection that the group menu cannot show", () => {
  const props = { id: "open", label: "Open", action: { kind: "command", target: { command: open.ref } } } as const;
  expect(() => renderGroup(<NavigationAction {...props} iconColor="red" />)).toThrow("iconColor");
  expect(() => renderGroup(<NavigationAction {...props} selected />)).toThrow("selected");
  expect(renderGroup(<NavigationAction {...props} selected={false} />).contextMenuActions).toHaveLength(1);
});

test("spaces and failed conditions between controls are ignored, other text is named", async () => {
  const none: string[] = [];
  const missing = none.join();
  const view = renderView(editor, (body) => (
    <>
      {body}{" "}
      <Action subject="view" command={open.ref}>
        {({ icon, label }) => (
          <>
            {icon} {label}
          </>
        )}
      </Action>
      {none.length && <Panel id="details" view={info.ref} side="right" />}
      {missing && <Panel id="details" view={info.ref} side="right" />}
      <Live>
        {() => (
          <>
            <Section id="links">
              <NavigationAction id="a" label="A" /> <NavigationAction id="b" label="B" />
            </Section>{" "}
          </>
        )}
      </Live>
    </>
  ));
  expect(view.content.map((child) => child.kind)).toEqual(["body", "action", "live"]);
  expect(view.content[1]).toMatchObject({ layout: ["icon", "label"] });
  const live = view.content.find((child) => child.kind === "live");
  const snapshot = await live?.query?.({} as never, { renderer: { rendererId: "editor" } });
  expect(snapshot?.content[0].rows.map((row) => row.id)).toEqual(["a", "b"]);

  expect(() => renderView(editor, (body) => <>{body} Open</>)).toThrow('" Open"');
  expect(() => renderView(editor, (body) => <>{[body, 3]}</>)).toThrow('"3"');
  expect(() => renderTreeRow("Open")).toThrow('"Open"');
});

test("composition errors name the mistake and the element that caused it", async () => {
  const withLive = (body: ReactNode) => (
    <>
      {body}
      <Live>{() => <NavigationAction id="open" label="Open" />}</Live>
    </>
  );
  const view = renderView(editor, withLive);
  expect(() => renderView(view, withLive)).toThrow("one Live");
  const panels = Array.from({ length: 64 }, (_, index) => (
    <Panel key={index} id={`panel-${index}`} view={info.ref} side="right" />
  ));
  expect(() =>
    renderView(editor, (body) => (
      <>
        {body}
        {panels}
      </>
    )),
  ).toThrow("at most 64");
  expect(() => renderView(editor, () => null)).toThrow("found 0");
  const ArchiveAction = () => <Action subject="view" command={open.ref} />;
  expect(() =>
    renderView(editor, (body) => (
      <>
        {body}
        <ArchiveAction />
      </>
    )),
  ).toThrow(/ArchiveAction.*function/);
  expect(() => renderView(editor, (body) => <main>{body}</main>)).toThrow("<main>");
  const live = view.content.find((child) => child.kind === "live");
  await expect(live?.query?.({} as never, { renderer: { rendererId: "editor" } })).rejects.toThrow(
    /NavigationAction.*Section/,
  );
});
