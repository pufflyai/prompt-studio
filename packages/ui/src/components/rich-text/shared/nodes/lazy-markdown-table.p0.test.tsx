import { expect, spyOn, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { act } from "react-test-renderer";
import { labelOf, renderWithFocus } from "@/test-utils/keyboard";
import { psTheme } from "@/theme";
import { LazyMarkdownTable } from "./lazy-markdown-table";

test("a failed Markdown table keeps a bounded first page visible without changing the source", async () => {
  await import("@/components/data-table/edit-mode-data-table");
  const failure = new Error("Table controls unavailable");
  using report = spyOn(globalThis, "reportError").mockImplementation(() => {});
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
            throw failure;
          },
        }}
      />
    </ChakraProvider>,
  );
  try {
    expect(report).toHaveBeenCalledTimes(1);
    expect(report.mock.calls[0][0]).toBe(failure);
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

test.each(["click", "Enter"])("the first visible Markdown cell opens one draft on %s", async (action) => {
  const pending = Promise.withResolvers<void>();
  let ready = false;
  const opened: string[] = [];
  const view = await renderWithFocus(
    <ChakraProvider value={psTheme}>
      <LazyMarkdownTable
        data={[{ id: "row", owner: "Alice" }]}
        isReadOnly={false}
        editMode={{
          columns: [{ id: "owner", label: "Owner", alignment: null }],
          onColumnsChange: () => {},
          onDataChange: () => {},
          renderHeader: (column) => {
            if (!ready) throw pending.promise;
            return column.label;
          },
          createDraft: (target) => {
            opened.push(target.value);
            return { commit() {}, dispose() {} };
          },
          renderCellEditor: ({ value }) => <input defaultValue={value} />,
        }}
      />
    </ChakraProvider>,
  );
  try {
    const loading = () => view.byRole("status").find((node) => node.props["aria-label"] === "Loading table");
    expect(loading()?.props["aria-busy"]).toBe("true");
    expect(view.byTag("td").some((cell) => labelOf(cell) === "Alice")).toBe(false);
    // Portals mount under the test renderer's fake document body.
    Object.assign(document.body, { createNodeMock: () => null });
    await act(async () => {
      ready = true;
      pending.resolve();
    });
    expect(loading()).toBeUndefined();
    const cell = view.byLabel("Alice");
    expect(cell.props.tabIndex).toBe(0);
    if (action === "click") await act(async () => cell.props.onClick());
    else expect(await view.press("Alice", action)).toBe(true);
    expect(opened).toEqual(["Alice"]);
    expect(view.byTag("td").some((node) => node.props["data-editing"] === "true")).toBe(true);
  } finally {
    await view.unmount();
  }
});
