import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "../../theme";
import { KanbanRendererAttributeBadge } from "./kanban-renderer-attribute-badge";
import { renderAttributeBadge } from "./kanban-renderer-helpers";

test("editable boolean attributes render an accessible checked or unchecked switch", () => {
  for (const enabled of [true, false]) {
    const badge = renderAttributeBadge(
      { id: "enabled", label: "Agent On", type: { kind: "boolean" }, editable: true },
      { id: "agent", title: "Agent", attributes: { enabled } },
    );
    expect(badge?.value).toBe(enabled);
    const html = renderToStaticMarkup(
      <ChakraProvider value={psTheme}>
        <KanbanRendererAttributeBadge badge={badge!} onChange={() => {}} />
      </ChakraProvider>,
    );
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-label="Agent On"');
    const input = html.match(/<input\b[^>]*role="switch"[^>]*>/)?.[0];
    expect(input).not.toMatch(/aria-labelledby="[^"]+"/);
    expect(html).toContain(`data-state="${enabled ? "checked" : "unchecked"}"`);
  }
});
