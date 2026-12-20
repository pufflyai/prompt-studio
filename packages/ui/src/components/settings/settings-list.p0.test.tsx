import { expect, test } from "bun:test";
import { ChakraProvider, Input } from "@chakra-ui/react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "../../theme";
import { ParamEditor } from "../param-editor/param-editor";
import { SettingsGroup, SettingsList, type SettingsListField, SettingsRow } from "./settings-list";

interface Element {
  tag: string;
  attributes: Record<string, string>;
  text: string;
}

const render = (node: ReactNode) => renderToStaticMarkup(<ChakraProvider value={psTheme}>{node}</ChakraProvider>);

/** Elements with their attributes and their text up to the next tag, so assertions do not depend on markup order. */
const elements = (html: string): Element[] =>
  [...html.replace(/<style[^>]*>[\s\S]*?<\/style>/g, "").matchAll(/<([a-z0-9]+)([^>]*)>([^<]*)/g)].map((match) => ({
    tag: match[1]!,
    attributes: Object.fromEntries([...match[2]!.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map((a) => [a[1], a[2] ?? ""])),
    text: match[3]!,
  }));

const find = (all: Element[], predicate: (element: Element) => boolean) => {
  const match = all.find(predicate);
  if (!match) throw new Error("No matching element");
  return match;
};
const byId = (all: Element[], id: string) => find(all, (element) => element.attributes.id === id);
/** The text an `aria-labelledby` list reads, joined like a screen reader does. */
const labelledBy = (all: Element[], element: Element) =>
  (element.attributes["aria-labelledby"] ?? "")
    .split(" ")
    .map((id) => byId(all, id).text)
    .join(", ");

test("settings controls keep the extension's values, labels and descriptions", () => {
  const all = elements(
    render(
      <ParamEditor
        variant="settings"
        renderGroupFooter={(group) => <button type="button">{group.id} credentials</button>}
        groups={[
          {
            id: "run",
            title: "Run",
            params: [
              { id: "enabled", type: "boolean", name: "Retry", description: "On failure", defaultValue: false },
              { id: "date", type: "date", name: "Due", description: "Deadline", defaultValue: "2026-01-01" },
              { id: "owner", type: "resource", name: "Owner", editable: true, options: [], defaultValue: "" },
              { id: "notes", type: "markdown", name: "Notes", defaultValue: "Line one\nLine two" },
              { id: "count", type: "number", name: "Attempts", description: "Limit", defaultValue: 3 },
              { id: "branch", type: "text", name: "Branch", description: "Target", defaultValue: "main" },
              {
                id: "stages",
                type: "selection",
                name: "Stages",
                description: "Included",
                multiSelect: true,
                defaultValue: ["a", "b"],
                options: [
                  { id: "a", name: "One" },
                  { id: "b", name: "Two" },
                ],
              },
            ],
          },
        ]}
        defaultValues={{ enabled: true }}
      />,
    ),
  );
  expect(all.filter((e) => e.text === "run credentials")).toHaveLength(1);
  expect(all.filter((e) => e.text === "Owner")).toHaveLength(1);
  expect(all.some((e) => e.tag === "input" && e.attributes.value?.includes("Line one"))).toBe(false);
  const spin = find(all, (e) => e.attributes.role === "spinbutton");
  const step = find(all, (e) => e.attributes["data-part"] === "increment-trigger");
  expect(step.attributes["aria-controls"]).toBe(spin.attributes.id);
  const toggle = find(all, (e) => e.attributes.type === "checkbox");
  expect(toggle.attributes.checked).toBeDefined();
  expect(byId(all, toggle.attributes["aria-labelledby"]!).attributes.for).toBe(toggle.attributes.id);
  for (const [label, detail] of [
    ["Retry", "On failure"],
    ["Attempts", "Limit"],
    ["Due", "Deadline"],
    ["Branch", "Target"],
    ["Stages, One, Two", "Included"],
  ] as const) {
    const field = find(
      all,
      (e) =>
        Boolean(e.attributes["aria-labelledby"]) &&
        labelledBy(all, e) === label &&
        Boolean(e.attributes["aria-describedby"]),
    );
    expect(byId(all, field.attributes["aria-describedby"]!).text).toBe(detail);
  }
});

const list = (...fields: SettingsListField[]) => <SettingsList groups={[{ id: "group", title: "Group", fields }]} />;

test("a switch is named by its row's label and described by its description", () => {
  const all = elements(
    render(
      list({
        id: "notifications",
        type: "boolean",
        label: "Notifications",
        description: "Notify when a run finishes.",
        value: true,
        onChange: () => {},
      }),
    ),
  );
  const input = find(all, (element) => element.tag === "input");

  expect(labelledBy(all, input)).toBe("Notifications");
  expect(byId(all, input.attributes["aria-describedby"]!).text).toBe("Notify when a run finishes.");
  // Zag's root label and the row's label both point at the input, so clicking either toggles the switch.
  expect(find(all, (element) => element.attributes["data-part"] === "root").attributes.for).toBe(input.attributes.id);
  const rowLabel = byId(all, input.attributes["aria-labelledby"]!);
  expect(rowLabel.tag).toBe("label");
  expect(rowLabel.attributes.for).toBe(input.attributes.id);
  const section = find(all, (element) => element.tag === "section");
  expect(byId(all, section.attributes["aria-labelledby"]!).tag).toBe("h2");
});

test("a selection reads its setting and value, and shows a placeholder for a value it does not know", () => {
  const all = elements(
    render(
      list(
        {
          id: "theme",
          type: "selection",
          label: "Theme",
          description: "Colors for every view.",
          value: "dark",
          options: [{ id: "dark", name: "Prompt Dark", icon: "eye" }],
          onChange: () => {},
        },
        { id: "model", type: "selection", label: "Model", value: "", options: [], onChange: () => {} },
      ),
    ),
  );
  const [theme, model] = all.filter((element) => element.tag === "button");

  expect(labelledBy(all, theme!)).toBe("Theme, Prompt Dark");
  expect(byId(all, theme!.attributes["aria-describedby"]!).text).toBe("Colors for every view.");
  // The selected option's icon shows in the trigger, before the value.
  expect(all.filter((element) => element.tag === "svg").length).toBeGreaterThanOrEqual(2);
  // A button's row label is plain text: a click on it must not open the menu.
  expect(byId(all, theme!.attributes["aria-labelledby"]!.split(" ")[0]!).tag).toBe("span");
  expect(labelledBy(all, model!)).toBe("Model, Choose…");
});

test("an action reads its own label, then the setting, and its value keeps its full text", () => {
  const all = elements(
    render(
      list({
        id: "folder",
        type: "action",
        label: "Project folder",
        description: "New workspaces go here.",
        value: "~/Projects/default",
        actionLabel: "Change",
        onActivate: () => {},
      }),
    ),
  );
  const button = find(all, (element) => element.tag === "button");

  expect(labelledBy(all, button)).toBe("Change, Project folder");
  expect(byId(all, button.attributes["aria-describedby"]!).text).toBe("New workspaces go here.");
  expect(find(all, (element) => element.tag === "code").attributes.title).toBe("~/Projects/default");
});

test("a custom control gets the row's naming and disabled state; a plain node makes the row a group", () => {
  const all = elements(
    render(
      <SettingsGroup title="Project" headingAs="h3">
        <SettingsRow label="Name" description="Up to 40 characters." disabled wide>
          {(control) => <Input {...control} defaultValue="Prompt Studio" />}
        </SettingsRow>
        <SettingsRow label="Sync" status="Saving…">
          <span>On</span>
        </SettingsRow>
      </SettingsGroup>,
    ),
  );
  const input = find(all, (element) => element.tag === "input");

  expect(labelledBy(all, input)).toBe("Name");
  expect(input.attributes).toHaveProperty("disabled");
  const group = find(all, (element) => element.attributes.role === "group");
  expect(labelledBy(all, group)).toBe("Sync");
  // Every row keeps its status region mounted, so a status that appears later is announced.
  expect(all.filter((element) => element.attributes.role === "status").map((element) => element.text)).toEqual([
    "",
    "Saving…",
  ]);
  expect(find(all, (element) => element.tag === "h3").text).toBe("Project");
});

test("wide rows stack under their label in a narrow group", () => {
  const html = render(
    list({ id: "folder", type: "action", label: "Folder", value: "~", actionLabel: "Change", onActivate: () => {} }),
  );

  expect(html).toContain("container-name:settings");
  expect(html).toMatch(
    /@container settings \(max-width: 28rem\)\{[^}]*\[data-wide\]\{grid-template-columns:minmax\(0, 1fr\)/,
  );
});

test("group actions sit in the group heading, before its rows", () => {
  const html = render(
    <ParamEditor
      variant="settings"
      groups={[
        {
          id: "connection",
          title: "Acme",
          description: "Connected",
          params: [{ id: "token", type: "readOnly", name: "Bot token", value: "••••" }],
        },
      ]}
      renderGroupActions={(group) => <button type="button">Edit {group.title}</button>}
    />,
  );
  const all = elements(html);
  const heading = all.findIndex((element) => element.text === "Acme");
  const action = all.findIndex((element) => element.tag === "button" && element.text === "Edit Acme");
  const row = all.findIndex((element) => element.text === "Bot token");
  expect(heading).toBeGreaterThanOrEqual(0);
  expect(action).toBeGreaterThan(heading);
  expect(action).toBeLessThan(row);
  expect(render(<SettingsGroup title="Acme">rows</SettingsGroup>)).not.toContain("<button");
});
