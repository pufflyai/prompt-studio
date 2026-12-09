import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToString } from "react-dom/server";
import { psTheme } from "@/theme/theme";
import { VirtualList } from "./virtual-list";

test("a 5000-row first paint mounts only visible rows and the bounded overscan", () => {
  const items = Array.from({ length: 5000 }, (_, index) => ({ id: String(index) }));
  const html = renderToString(
    <ChakraProvider value={psTheme}>
      <VirtualList
        items={items}
        itemKey={(row) => row.id}
        scrollRef={{ current: null }}
        estimateSize={32}
        initialRect={{ width: 800, height: 600 }}
      >
        {(row) => <span>Row {row.id}</span>}
      </VirtualList>
    </ChakraProvider>,
  );
  expect(html.match(/role="listitem"/g)!.length).toBeLessThan(30);
  expect(html).toContain("Row 0");
  expect(html).not.toContain("Row 4999");
});
