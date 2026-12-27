import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "@/theme";
import { DataTable } from "./data-table";

test("the same table supports moving the page controls and showing the data before the toolbar", () => {
  const html = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <DataTable data={[]} contentPlaceholder={<p>Loading data</p>}>
        {({ content, toolbar, pagination }) => (
          <section>
            {pagination}
            {content}
            {toolbar && <aside>Saved views</aside>}
          </section>
        )}
      </DataTable>
    </ChakraProvider>,
  );
  expect(html).toContain("Loading data");
  expect(html.indexOf("Saved views")).toBeGreaterThan(html.indexOf("Loading data"));
});
