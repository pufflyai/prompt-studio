import { expect, test } from "bun:test";
import { ChakraProvider, Table } from "@chakra-ui/react";
import { getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { renderWithFocus } from "@/test-utils/keyboard";
import { psTheme } from "@/theme";
import { ROVING_PAGE_SIZE, useRovingFocus } from "@/utils/roving-focus";
import { DataTableBodyRow } from "./data-table-table-parts";
import type { RowData } from "./types";

const people: RowData[] = [
  { id: "a", name: "Ada" },
  { id: "b", name: "Grace" },
  { id: "c", name: "Linus" },
];

// The grid's wiring: interactive rows share one roving group.
const Rows = (props: { opened: unknown[]; interactive: (row: RowData) => boolean }) => {
  const { opened, interactive } = props;
  const table = useReactTable({
    data: people,
    columns: [{ id: "name", accessorKey: "name", header: "Name" }],
    getRowId: (row) => String(row.id),
    getCoreRowModel: getCoreRowModel(),
  });
  const rows = table.getRowModel().rows;
  const focus = useRovingFocus<HTMLTableRowElement>({
    ids: rows.filter((row) => interactive(row.original)).map((row) => row.id),
    orientation: "vertical",
    pageSize: ROVING_PAGE_SIZE,
  });
  return (
    <ChakraProvider value={psTheme}>
      <Table.Root>
        <Table.Body>
          {rows.map((row) => (
            <DataTableBodyRow
              key={row.id}
              row={row}
              rowIsInteractive={interactive(row.original)}
              rowIsActive={false}
              rowIsSelected={false}
              wrapRows={false}
              onRowClick={(record) => opened.push(record.id)}
              focus={focus.getItemProps(row.id)}
            />
          ))}
        </Table.Body>
      </Table.Root>
    </ChakraProvider>
  );
};

test("clickable data-table rows are one Tab stop that skips other rows and opens with Enter and Space", async () => {
  const opened: unknown[] = [];
  const view = await renderWithFocus(<Rows opened={opened} interactive={(row) => row.id !== "b"} />);
  try {
    const focusable = () => view.byTag("tr").filter((row) => row.props.tabIndex !== undefined);
    expect(focusable().map((row) => row.props.tabIndex)).toEqual([0, -1]);
    await view.press("Ada", "Enter");
    await view.press("Ada", " ");
    expect(opened).toEqual(["a", "a"]);
    expect(await view.press("Ada", "ArrowDown")).toBe(true);
    expect(focusable().map((row) => row.props.tabIndex)).toEqual([-1, 0]);
    await view.press("Linus", "Enter");
    expect(opened).toEqual(["a", "a", "c"]);
  } finally {
    await view.unmount();
  }
});
