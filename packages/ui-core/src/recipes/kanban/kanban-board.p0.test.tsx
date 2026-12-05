import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { KanbanRenderer } from "./kanban-renderer";

test("a board or grouped list can show cards with only a title and stage", () => {
  for (const mode of ["board", "list"] as const) {
    const html = renderToStaticMarkup(
      <KanbanRenderer
        mode={mode}
        stages={[{ id: "inbox", label: "Inbox" }]}
        items={[{ id: "one", title: "First idea", stage: "inbox" }]}
        onSelect={() => {}}
        onMove={() => {}}
      />,
    );
    expect(html).toContain("First idea");
    expect(html).toContain("Inbox");
  }
});
