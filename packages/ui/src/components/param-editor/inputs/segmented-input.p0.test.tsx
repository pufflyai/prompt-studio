import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderWithFocus } from "@/test-utils/keyboard";
import { psTheme } from "@/theme";
import { SegmentedInput } from "./segmented-input";

test("a segmented parameter is one Tab stop whose arrow keys choose the next option", async () => {
  const changes: string[] = [];
  const view = await renderWithFocus(
    <ChakraProvider value={psTheme}>
      <SegmentedInput
        id="align"
        name="Alignment"
        defaultValue="center"
        options={[
          { id: "start", name: "Start" },
          { id: "center", name: "Center" },
          { id: "end", name: "End" },
        ]}
        onChange={(_id, value) => changes.push(value)}
      />
    </ChakraProvider>,
  );
  try {
    expect(view.tabStops("radio")).toEqual(["Center"]);
    await view.press("Center", "ArrowLeft");
    expect(changes).toEqual(["start"]);
    expect(view.tabStops("radio")).toEqual(["Start"]);
    await view.press("Start", "ArrowLeft");
    expect(changes).toEqual(["start", "end"]);
    expect(view.byRole("radio").map((radio) => radio.props["aria-checked"])).toEqual([false, false, true]);
  } finally {
    await view.unmount();
  }
});
