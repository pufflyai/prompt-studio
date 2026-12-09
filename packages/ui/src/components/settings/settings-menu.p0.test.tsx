import { expect, test } from "bun:test";
import { ChakraProvider, Input } from "@chakra-ui/react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "../../theme";
import { SettingsGroup, SettingsMenu, SettingsRow } from "./settings-menu";

// Markup without Emotion's style tags and class names, so assertions read like the DOM.
const render = (node: ReactNode) =>
  renderToStaticMarkup(<ChakraProvider value={psTheme}>{node}</ChakraProvider>)
    .replace(/<style[^>]*>[\s\S]*?<\/style>/g, "")
    .replace(/ class="[^"]*"/g, "");
const attribute = (html: string, pattern: RegExp) => html.match(pattern)?.[1];

test("a switch row's label points at the switch and its description describes it", () => {
  const html = render(
    <SettingsMenu
      groups={[
        {
          id: "beta",
          title: "Beta features",
          fields: [
            {
              id: "notifications",
              type: "boolean",
              label: "Notifications",
              description: "Notify when a run finishes.",
              value: true,
              onChange: () => {},
            },
          ],
        },
      ]}
    />,
  );

  const inputId = attribute(html, /<input[^>]*\bid="([^"]+)"/);
  expect(inputId).toBeDefined();
  expect(html).toContain(`<label id="${inputId}-label" for="${inputId}">Notifications</label>`);
  // The switch's own label element and the input's name point at the same ids.
  expect(html).toContain(`for="${inputId}"><input`);
  expect(html).toContain(`aria-labelledby="${inputId}-label"`);
  expect(attribute(html, /<input[^>]*aria-describedby="([^"]+)"/)).toBe(`${inputId}-description`);
  expect(html).toContain(`id="${inputId}-description"`);
  // The group is a labelled section.
  expect(attribute(html, /<section[^>]*aria-labelledby="([^"]+)"/)).toBe(attribute(html, /<h2[^>]*id="([^"]+)"/));
});

test("an action names what it acts on, and its value stays readable when cut short", () => {
  const html = render(
    <SettingsMenu
      groups={[
        {
          id: "storage",
          title: "Storage",
          fields: [
            {
              id: "folder",
              type: "action",
              label: "Project folder",
              value: "~/Projects/default",
              actionLabel: "Change",
              onActivate: () => {},
            },
          ],
        },
      ]}
    />,
  );

  expect(html).toContain('aria-label="Change project folder"');
  expect(html).toContain('title="~/Projects/default"');
  // A row whose control is not wired to the label is a labelled group instead.
  const labelledBy = attribute(html, /role="group"[^>]*aria-labelledby="([^"]+)"/);
  expect(html).toContain(`<span id="${labelledBy}">Project folder</span>`);
  expect(html).toContain('data-wide=""');
});

test("a custom control gets the row's label and description through the render function", () => {
  const html = render(
    <SettingsGroup title="Project">
      <SettingsRow label="Name" description="Up to 40 characters." status="Saving…" wide>
        {(control) => <Input {...control} defaultValue="Prompt Studio" />}
      </SettingsRow>
    </SettingsGroup>,
  );

  const inputId = attribute(html, /<input[^>]*\bid="([^"]+)"/);
  expect(html).toContain(`for="${inputId}"`);
  expect(html).toContain(`aria-describedby="${inputId}-description"`);
  expect(html).toContain('<span role="status">Saving…</span>');
  expect(html).not.toContain('role="group"');
});
