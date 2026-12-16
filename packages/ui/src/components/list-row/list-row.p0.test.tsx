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
  it("announces changing status alongside the description without renaming the option", () => {
    const html = renderToString(
      <ChakraProvider value={psTheme}>
        <ListRow label="Discussions" description="Team" endContent="New activity" endContentAsDescription />
      </ChakraProvider>,
    );
    const label = html.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(label).toBeTruthy();
    expect(label).not.toContain(" ");
    expect(html).toContain(`aria-describedby="${label}-description ${label}-end"`);
    expect(html).toContain(`id="${label}-end"`);
  });

  it("renders inline actions without nesting buttons", () => {
    expect(hasNestedButtons(renderRow())).toBe(false);
  });
});
