import { describe, expect, it } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToString } from "react-dom/server";
import { psTheme } from "../../theme";
import { ListRow } from "./list-row";

const hasNestedButtons = (html: string) => {
  let depth = 0;

  for (const match of html.matchAll(/<\/?button\b[^>]*>/g)) {
    const tag = match[0];
    if (tag.startsWith("</")) {
      depth = Math.max(0, depth - 1);
      continue;
    }

    if (depth > 0) return true;
    depth += 1;
  }

  return false;
};

const renderRow = () =>
  renderToString(
    <ChakraProvider value={psTheme}>
      <ListRow
        id="workspaces"
        label="Workspaces"
        actions={[{ id: "new-workspace", label: "New workspace", onAction: () => undefined }]}
      />
    </ChakraProvider>,
  );

describe("ListRow", () => {
  it("renders inline actions without nesting buttons", () => {
    expect(hasNestedButtons(renderRow())).toBe(false);
  });

  // Browsers never deliver drops to a disabled button, and a date label or empty state can be a drop target.
  it("renders a disabled row, such as a date label, as static text instead of a button", () => {
    const html = renderToString(
      <ChakraProvider value={psTheme}>
        <ListRow id="today" label="Today" disabled />
      </ChakraProvider>,
    );
    expect(html).not.toContain("<button");
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain("tabindex");
  });
});
