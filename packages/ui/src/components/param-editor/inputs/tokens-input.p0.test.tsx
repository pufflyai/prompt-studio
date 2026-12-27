import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "@/theme";
import { TokensInput } from "./tokens-input";

const markup = (format?: "email") =>
  renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <TokensInput
        id="to"
        name="To"
        format={format}
        defaultValue={["mia@example.com", "wrong"]}
        hideLabel
        onChange={() => {}}
      />
    </ChakraProvider>,
  );

test("each address is a bubble, and only one that is not an address is marked", () => {
  const html = markup("email");
  expect(html).toContain("mia@example.com");
  expect(html.match(/data-tag-invalid=""/g)).toHaveLength(1);
  expect(markup()).not.toContain('data-tag-invalid=""');
});
