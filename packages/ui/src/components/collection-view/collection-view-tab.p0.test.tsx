import { expect, test } from "bun:test";
import { ChakraProvider, LocaleProvider, Tabs } from "@chakra-ui/react";
import { renderWithFocus } from "@/test-utils/keyboard";
import { psTheme } from "@/theme";
import { CollectionViewTab } from "./collection-view-tab";

const renderTab = (locale: string, moves: string[]) =>
  renderWithFocus(
    <ChakraProvider value={psTheme}>
      <LocaleProvider locale={locale}>
        <Tabs.Root value="board">
          <Tabs.List>
            <CollectionViewTab
              id="board"
              title="Board"
              dirty={false}
              actions={[]}
              reorderable
              onMove={(direction) => moves.push(direction)}
            />
          </Tabs.List>
        </Tabs.Root>
      </LocaleProvider>
    </ChakraProvider>,
  );

test("moving a view tab with Alt and an arrow follows the reading direction", async () => {
  const moves: string[] = [];
  const ltr = await renderTab("en", moves);
  try {
    await ltr.press("Board", "ArrowLeft", { altKey: true });
  } finally {
    await ltr.unmount();
  }
  const rtl = await renderTab("ar", moves);
  try {
    await rtl.press("Board", "ArrowLeft", { altKey: true });
  } finally {
    await rtl.unmount();
  }
  expect(moves).toEqual(["previous", "next"]);
});
