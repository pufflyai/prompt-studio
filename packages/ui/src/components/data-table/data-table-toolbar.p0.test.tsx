import { describe, expect, it } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToString } from "react-dom/server";
import { psTheme } from "@/theme";
import { DataTable } from "./data-table";

const renderTable = (editable: boolean, showToolbar?: boolean, query?: string) =>
  renderToString(
    <ChakraProvider value={psTheme}>
      <DataTable
        data={[{ Name: "Alex" }, { Name: "Morgan" }]}
        toolbarStorageKey={`table-toolbar-${crypto.randomUUID()}`}
        editMode={
          editable
            ? {
                columns: [{ id: "Name", label: "Name", alignment: null }],
                onDataChange: () => {},
                onColumnsChange: () => {},
              }
            : undefined
        }
        {...{ showToolbar, search: query === undefined ? undefined : { value: query, onValueChange: () => {} } }}
      />
    </ChakraProvider>,
  );

describe("external table toolbar", () => {
  it("retains the existing toolbar by default in both modes", () => {
    for (const editable of [false, true])
      expect(renderTable(editable).includes('aria-label="Search this view"')).toBe(true);
  });
  it("can render only the grid in both modes", () => {
    for (const editable of [false, true]) {
      const html = renderTable(editable, false);
      expect(html.includes('aria-label="Search this view"')).toBe(false);
      expect(html.includes('aria-label="Add view"')).toBe(false);
      expect(html.includes("Alex")).toBe(true);
    }
  });
  it("supports controlled search while its internal toolbar is hidden", () => {
    for (const editable of [false, true]) {
      const html = renderTable(editable, false, "Alex");
      expect(html.includes("Alex")).toBe(true);
      expect(html.includes("Morgan")).toBe(false);
    }
  });
});
