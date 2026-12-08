import { expect, test } from "bun:test";
import { resolveTheme } from "../../theme";
import { terminalTheme } from "./terminal-theme";

test("the terminal uses the resolved concrete editor mode and contributed ANSI palette", () => {
  const appearance = resolveTheme(
    { colors: { "terminal.ansiGreen": "#123456", "terminal.background": "#202020" } },
    "dark",
  );
  expect(terminalTheme(appearance)).toMatchObject({
    green: "#123456",
    background: "#202020",
    cursor: expect.stringMatching(/^#/),
  });
});
