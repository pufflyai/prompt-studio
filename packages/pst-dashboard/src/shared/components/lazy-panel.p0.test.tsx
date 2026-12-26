import "@/i18n";
import { expect, test } from "bun:test";
import { ChakraProvider, ErrorBoundary, psTheme } from "@pstdio/ui";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { lazyPanel } from "./lazy-panel";

test("a failed view import can be retried while another mounted editor keeps its identity", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let attempts = 0;
  const Panel = lazyPanel(async () => {
    if (++attempts === 1) throw new Error("Offline");
    return { default: ({ label }: { label: string }) => <span>{label}</span> };
  });
  let root!: ReactTestRenderer;
  const render = (open: boolean) => (
    <ChakraProvider value={psTheme}>
      <ErrorBoundary fallback={<span>project failure</span>}>
        <input defaultValue="editor" />
        {open && <Panel label="Online" />}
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
    const retry = root.root.findByType("button");
    await act(async () => retry.props.onClick());
    expect(root.root.findByType("input")).toBe(editor);
    expect(root.root.findByType("span").children).toContain("Online");
    await act(async () => root.update(render(false)));
    await act(async () => root.update(render(true)));
    expect(root.root.findByType("span").children).toContain("Online");
    expect(attempts).toBe(2);
  } finally {
    await act(async () => root?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
