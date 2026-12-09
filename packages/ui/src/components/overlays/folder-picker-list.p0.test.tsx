import { expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderWithFocus } from "@/test-utils/keyboard";
import { psTheme } from "@/theme";
import { FolderPickerList } from "./folder-picker-list";

const entries = ["Archive", "Drafts", "Downloads", "notes.md", "Photos"].map((name) => ({
  name,
  path: `/home/${name}`,
  isDirectory: !name.includes("."),
}));

test("folders are a listbox with one Tab stop that arrows and typed names move through", async () => {
  const view = await renderWithFocus(
    <ChakraProvider value={psTheme}>
      <FolderPickerList entries={entries} query="" disabled={false} onNavigate={() => undefined} />
    </ChakraProvider>,
  );
  try {
    expect(view.byRole("listbox")).toHaveLength(1);
    expect(view.tabStops("option")).toEqual(["Archive"]);
    await view.press("Archive", "ArrowDown");
    expect(view.tabStops("option")).toEqual(["Drafts"]);
    await view.press("Drafts", "p");
    expect(view.tabStops("option")).toEqual(["Photos"]);
    await view.press("Photos", "Home");
    expect(view.tabStops("option")).toEqual(["Archive"]);
  } finally {
    await view.unmount();
  }
});
