import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "@/theme";
import { ViewComposition, ViewLayout } from "../view-layout";
import { Board, ResourceList } from "./index";

for (const Surface of [Board, ResourceList]) {
  test("a custom layout receives independently placeable controls and content with no platform or data provider", () => {
    const html = renderToStaticMarkup(
      <ChakraProvider value={psTheme}>
        <Surface storageKey="standalone" rows={[]} attributes={[]} contentPlaceholder={<p>Waiting for items</p>}>
          {({ toolbar, content, dialog }) => (
            <section>
              <aside>{toolbar ? "Custom filters" : "Missing"}</aside>
              {content}
              {dialog}
            </section>
          )}
        </Surface>
      </ChakraProvider>,
    );
    expect(html).toContain("Custom filters");
    expect(html).toContain("Waiting for items");
  });
}

test("hidden controls leave no empty groups around the board content", () => {
  const html = renderToStaticMarkup(
    <ViewComposition
      value={{
        kind: "kanban",
        layout: [
          { direction: "column", children: [{ direction: "row", children: ["toolbar"] }] },
          "content",
          { direction: "row", children: ["dialog"] },
        ],
      }}
    >
      <ViewLayout name="kanban" parts={{ toolbar: null, content: <main>Board</main>, dialog: false }} />
    </ViewComposition>,
  );
  expect(html).toBe("<main>Board</main>");
});
