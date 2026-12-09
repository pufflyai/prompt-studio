import { expect, test } from "bun:test";
import { ChakraProvider, LocaleProvider } from "@chakra-ui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { renderWithFocus } from "@/test-utils/keyboard";
import { psTheme } from "../../theme";
import { WindowTabs } from "./window-tabs";

test("a project that cannot close still has a selectable tab without a close control", () => {
  const html = renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <WindowTabs
        aria-label="Projects"
        tabs={[
          { id: "a", label: "Active" },
          { id: "b", label: "Other", closable: false },
        ]}
        selectedId="a"
        onSelect={() => {}}
        onClose={() => {}}
      />{" "}
    </ChakraProvider>,
  );
  expect(html).toContain('aria-label="Close Active"');
  expect(html).toContain('aria-label="Other"');
  expect(html).not.toContain('aria-label="Close Other"');
});

const keyboardTabs = [
  { id: "a", label: "Alpha" },
  { id: "b", label: "Bravo" },
  { id: "c", label: "Charlie", closable: false },
];

const KeyboardTabs = (props: { dir?: "ltr" | "rtl"; selectedId: string; events: string[]; reorderable?: boolean }) => {
  const { dir = "ltr", selectedId, events, reorderable } = props;
  return (
    <ChakraProvider value={psTheme}>
      <LocaleProvider locale={dir === "rtl" ? "he" : "en"}>
        <WindowTabs
          aria-label="Projects"
          tabs={keyboardTabs}
          selectedId={selectedId}
          onSelect={(id) => events.push(`select:${id}`)}
          onClose={(id) => events.push(`close:${id}`)}
          onReorder={reorderable ? (id, target) => events.push(`move:${id}>${target}`) : undefined}
        />
      </LocaleProvider>
    </ChakraProvider>
  );
};

test("window tabs keep one Tab stop, leaving close buttons to Delete", async () => {
  const events: string[] = [];
  const view = await renderWithFocus(<KeyboardTabs selectedId="b" events={events} />);
  try {
    expect(view.tabStops("tab")).toEqual(["Bravo"]);
    expect(view.byLabel("Close Bravo").props.tabIndex).toBe(-1);
    await view.press("Bravo", "Delete");
    await view.press("Charlie", "Delete");
    // A Mac keyboard's Delete key sends Backspace.
    await view.press("Alpha", "Backspace");
    expect(events).toEqual(["close:b", "close:a"]);
  } finally {
    await view.unmount();
  }
});

test("window tab arrows select the neighbouring tab in reading order and wrap", async () => {
  const events: string[] = [];
  const view = await renderWithFocus(<KeyboardTabs selectedId="a" events={events} />);
  try {
    await view.press("Alpha", "ArrowLeft");
    await view.press("Charlie", "Home");
    await view.press("Alpha", "End");
    expect(events).toEqual(["select:c", "select:a", "select:c"]);
  } finally {
    await view.unmount();
  }
  const rtlEvents: string[] = [];
  const rtl = await renderWithFocus(<KeyboardTabs dir="rtl" selectedId="a" events={rtlEvents} reorderable />);
  try {
    await rtl.press("Alpha", "ArrowLeft");
    expect(rtlEvents).toEqual(["select:b"]);
    await rtl.press("Alpha", "ArrowLeft", { altKey: true });
    expect(rtlEvents).toEqual(["select:b", "move:a>b"]);
  } finally {
    await rtl.unmount();
  }
});
