import { expect, test } from "bun:test";
import { defineCommand, defineExtension, defineView, workspaceSlots } from "../index";
import {
  Action,
  ActionGroup,
  Column,
  composeGroupActions,
  composeSurface,
  composeTabActions,
  composeTreeActions,
  NavigationAction,
  TreeAction,
  ViewPanel,
} from "./index";

const open = defineCommand({ id: "open", title: "Open", async run() {} });
const editor = defineView({ id: "editor", title: "Editor", body: { kind: "terminal", session: async () => ({}) } });
const info = defineView({ id: "info", title: "Info", body: { kind: "terminal", session: async () => ({}) } });

test("React surfaces bind commands and rich child views independently of command definitions", () => {
  const surface = composeSurface(
    <>
      <Action command={open.ref} slot={workspaceSlots.headerOverflow} icon="folder">
        {({ icon, label }) => (
          <Column>
            {label}
            {icon}
          </Column>
        )}
      </Action>
      <ViewPanel id="details" owner={editor.ref} view={info.ref} side="right" />
    </>,
  );
  const extension = defineExtension({ commands: [open], views: [editor, info], surface });
  expect(extension.commands[0]).toBe(open);
  expect(open).not.toHaveProperty("menus");
  expect(extension).not.toHaveProperty("viewMenus");
  expect(surface[0]).toMatchObject({
    kind: "action",
    command: open.ref,
    layout: [{ direction: "column", children: ["label", "icon"] }],
  });
  expect(surface[1]).toMatchObject({ kind: "panel", id: "details", owner: editor.ref, view: info.ref });
});
test("only complete, bounded action layouts cross the React boundary", () => {
  expect(() =>
    composeSurface(
      <Action command={open.ref} slot={workspaceSlots.headerOverflow}>
        {({ label }) => (
          <>
            {label}
            {label}
          </>
        )}
      </Action>,
    ),
  ).toThrow();
  expect(() => composeSurface(<button>open</button>)).toThrow();
});

test("dynamic navigation and tree actions retain their bindings and authored content", () => {
  const tab = composeTabActions(
    <ActionGroup id="files">
      <NavigationAction id="open" label="Open" action={{ kind: "command", target: { command: open.ref } }}>
        {({ icon, label }) => (
          <>
            {label}
            {icon}
          </>
        )}
      </NavigationAction>
    </ActionGroup>,
  );
  expect(tab.menu[0]?.rows[0]).toMatchObject({
    id: "open",
    action: { target: { command: open.ref } },
    actionLayout: ["label", "icon"],
  });
  const row = composeTreeActions(<TreeAction id="open" command={open.ref} disabled />);
  expect(row.contextMenuActions).toEqual([{ id: "open", command: open.ref, disabled: true }]);
  expect(
    composeGroupActions(
      <NavigationAction id="open" label="Open" action={{ kind: "command", target: { command: open.ref } }} />,
    ).contextMenuActions,
  ).toEqual([{ id: "open", label: "Open", action: { kind: "command", target: { command: open.ref } } }]);
  expect(() => composeTabActions(<button />)).toThrow();
});
