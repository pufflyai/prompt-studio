import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "@/theme";
import { ListRow } from "./list-row";

test("action layouts move the live icon and label while keeping the shortcut separate", () => {
  const html = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <ListRow
        label="Open document"
        icon={<span>Document icon</span>}
        actionLayout={[{ direction: "column", children: ["label", "icon"] }]}
        endContent={<span>Key binding</span>}
      />
    </ChakraProvider>,
  );
  const text = html.replace(/<style[^>]*>.*?<\/style>/gs, "").replace(/<[^>]*>/g, "");
  expect(text).toContain("Open documentDocument iconKey binding");
});
