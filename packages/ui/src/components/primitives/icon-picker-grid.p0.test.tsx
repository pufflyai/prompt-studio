import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderWithFocus } from "@/test-utils/keyboard";
import { psTheme } from "@/theme";
import { optionIcons } from "./icon-options";
import { IconPickerGrid } from "./icon-picker-grid";

const tabStop = (view: Awaited<ReturnType<typeof renderWithFocus>>) =>
  view
    .byTag("button")
    .filter((button) => button.props.tabIndex === 0)
    .map((button) => button.props["aria-label"]);

test("the icon grid is one Tab stop that moves by cell, by row and by typed name", async () => {
  const view = await renderWithFocus(
    <ChakraProvider value={psTheme}>
      <IconPickerGrid value="bug" options={optionIcons} onChange={() => undefined} />
    </ChakraProvider>,
  );
  try {
    expect(tabStop(view)).toEqual(["bug"]);
    await view.press("bug", "ArrowDown");
    expect(tabStop(view)).toEqual([optionIcons[2 + 8]!.label]);
    await view.press(optionIcons[10]!.label, "ArrowRight");
    expect(tabStop(view)).toEqual([optionIcons[11]!.label]);
    await view.press(optionIcons[11]!.label, "w");
    expect(tabStop(view)).toEqual(["workflow"]);
    await view.press("workflow", "r");
    expect(tabStop(view)).toEqual(["wrench"]);
  } finally {
    await view.unmount();
  }
});
