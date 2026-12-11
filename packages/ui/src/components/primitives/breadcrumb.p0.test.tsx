import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToString } from "react-dom/server";
import { psTheme } from "@/theme";
import { Breadcrumb } from "./breadcrumb";

/** The CSS rules emitted for the first element with `tag`, in source order. */
const rulesFor = (html: string, tag: string) => {
  const classes =
    html
      .match(new RegExp(`<${tag}[^>]*class="([^"]*)"`))?.[1]
      ?.split(" ")
      .filter((name) => name.startsWith("css-")) ?? [];
  return classes.flatMap((name) => html.match(new RegExp(`\\.${name}[^{]*\\{[^}]*\\}`, "g")) ?? []);
};

test("breadcrumb links show a focus ring for keyboard focus only", () => {
  const html = renderToString(
    <ChakraProvider value={psTheme}>
      <Breadcrumb
        items={[
          { id: "home", title: "Home", url: "/" },
          { id: "page", title: "Page" },
        ]}
      />
    </ChakraProvider>,
  );
  const rules = rulesFor(html, "a");
  const keyboard = rules.filter((rule) => rule.includes(":focus-visible"));
  const pointer = rules.filter((rule) => rule.includes(":focus,") || rule.includes(":focus)"));
  expect(keyboard.some((rule) => rule.includes("outline-style"))).toBe(true);
  expect(keyboard.some((rule) => rule.includes("outline:none"))).toBe(false);
  // The last pointer-focus rule wins over the recipe's ring.
  expect(pointer.at(-1)).toContain("outline:none");
});
