import { expect, test } from "bun:test";
import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkbenchIcon } from "./icon";

const render = (name?: string) =>
  renderToStaticMarkup(
    <ChakraProvider value={defaultSystem}>
      <WorkbenchIcon name={name} />
    </ChakraProvider>,
  );

test("workbench icons support packaged SVGs, retain a fallback for unrecognized names and reserve no space for omitted icons", () => {
  const svg = "data:image/svg+xml;base64,PHN2Zy8+";
  expect(render(svg)).toContain(`src="${svg}"`);
  expect(render("missing-status-icon")).toContain("<svg");
  expect(render("https://example.com/image.svg")).not.toContain("<img");
  expect(render()).not.toContain("<svg");
});
