import "@/i18n";
import { expect, test } from "bun:test";
import { ChakraProvider, ErrorBoundary, psTheme } from "@pstdio/ui";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { lazyPanel } from "./lazy-panel";

test("a cached import failure stays local across visits with no ineffective retry or editor remount", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let attempts = 0;
  const Panel = lazyPanel(async () => {
    attempts++;
    throw new TypeError("Failed to fetch dynamically imported module");
  });
  let root!: ReactTestRenderer;
  const render = (open: boolean) => (
    <ChakraProvider value={psTheme}>
      <ErrorBoundary fallback={<span>project failure</span>}>
        <input defaultValue="editor" />
        {open && <Panel />}
      </ErrorBoundary>
    </ChakraProvider>
  );
  try {
    await act(async () => {
      root = create(render(false));
    });
    const editor = root.root.findByType("input");
    expect(attempts).toBe(0);
    await act(async () => root.update(render(true)));
    expect(root.root.findByType("input")).toBe(editor);
    expect(root.root.findAllByProps({ role: "alert" }).length).toBeGreaterThan(0);
    expect(root.root.findAllByType("button")).toHaveLength(0);
    await act(async () => root.update(render(false)));
    await act(async () => root.update(render(true)));
    expect(root.root.findByType("input")).toBe(editor);
    expect(root.root.findAllByProps({ role: "alert" }).length).toBeGreaterThan(0);
    expect(attempts).toBe(1);
  } finally {
    await act(async () => root?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
