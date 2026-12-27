import { expect, it } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToString } from "react-dom/server";
import { psTheme } from "@/theme";
import { DataTable } from "../data-table/data-table";
import { type CollectionBarSlots, CollectionBarSlotsContext } from "./collection-view-bar";

const render = (slots: CollectionBarSlots) =>
  renderToString(
    <ChakraProvider value={psTheme}>
      <CollectionBarSlotsContext value={slots}>
        <DataTable data={[{ Name: "Alex" }]} toolbarStorageKey={`bar-slots-${crypto.randomUUID()}`} />
      </CollectionBarSlotsContext>
    </ChakraProvider>,
  );
const shown = (html: string) => ({
  views: html.includes('aria-label="Add view"'),
  filters: html.includes('aria-label="Filter"'),
});

it("leaves out only the parts that the view places elsewhere", () => {
  expect(shown(render({}))).toEqual({ views: true, filters: true });
  expect(shown(render({ views: null }))).toEqual({ views: false, filters: true });
  expect(shown(render({ views: null, filters: null }))).toEqual({ views: false, filters: false });
});
