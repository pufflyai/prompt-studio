import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderWithFocus } from "@/test-utils/keyboard";
import { psTheme } from "@/theme";
import { LazyMarkdownTable } from "./lazy-markdown-table";

test("a failed Markdown table keeps a bounded first page visible without changing the source", async () => {
  await import("@/components/data-table/edit-mode-data-table");
  const data = Array.from({ length: 500 }, (_, id) => ({ id, owner: `Owner ${id}` }));
  const view = await renderWithFocus(
    <ChakraProvider value={psTheme}>
      <LazyMarkdownTable
        data={data}
        initialPageSize={30}
        editMode={{
          columns: [{ id: "owner", label: "Owner", alignment: null }],
          onColumnsChange: () => {},
          onDataChange: () => {},
          renderHeader: () => {
            throw new Error("Table controls unavailable");
          },
        }}
      />
    </ChakraProvider>,
  );
  try {
    expect(view.byRole("alert")).toHaveLength(1);
    const cells = view.byTag("td");
    expect(cells).toHaveLength(30);
    expect(cells[0].children).toContain(data[0].owner);
    expect(cells.at(-1)?.children).toContain(data[29].owner);
    expect(data).toHaveLength(500);
  } finally {
    await view.unmount();
  }
});
