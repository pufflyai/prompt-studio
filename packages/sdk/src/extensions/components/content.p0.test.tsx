import { expect, test } from "bun:test";
import { defineCommand, defineExtension, defineView, workbenchResourceKinds } from "../index";
import {
  Action,
  Column,
  Live,
  NavigationAction,
  Panel,
  renderGroup,
  renderTreeRow,
  renderView,
  Section,
  TreeAction,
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
