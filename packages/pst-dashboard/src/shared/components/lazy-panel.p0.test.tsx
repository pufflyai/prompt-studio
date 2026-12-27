import { expect, test } from "bun:test";
import { ChakraProvider, ErrorBoundary, psTheme } from "@pstdio/ui";
import { Suspense } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import i18n from "@/i18n";
import { lazyPanel } from "./lazy-panel";

test("a cached import failure stays local across visits with no ineffective retry or editor remount", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  const language = i18n.language;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let attempts = 0;
  const chunk = Promise.withResolvers<never>();
  const Panel = lazyPanel(() => {
    attempts++;
    return chunk.promise;
  });
  let root!: ReactTestRenderer;
  const render = (open: boolean) => (
    <ChakraProvider value={psTheme}>
      <ErrorBoundary fallback={<span>project failure</span>}>
        <input defaultValue="editor" />
        {open && (
          <Suspense fallback={<progress />}>
            <Panel />
          </Suspense>
        )}
      </ErrorBoundary>
    </ChakraProvider>
  );
  try {
    await i18n.changeLanguage("fr");
    await act(async () => {
      root = create(render(false));
    });
    const editor = root.root.findByType("input");
    expect(attempts).toBe(0);
    await act(async () => root.update(render(true)));
    expect(root.root.findAllByType("progress")).toHaveLength(1);
    await act(async () => chunk.reject(new TypeError("Failed to fetch dynamically imported module")));
    expect(root.root.findByType("input")).toBe(editor);
    const alert = root.root.findByProps({ role: "alert" });
    for (const key of ["viewLoadFailed", "viewLoadRecovery"]) {
      const message = i18n.getResource("fr", "workbench", key);
      expect(alert.findAll((node) => node.children.includes(message)).length).toBeGreaterThan(0);
    }
    expect(root.root.findAllByType("button")).toHaveLength(0);
    await act(async () => root.update(render(false)));
    await act(async () => root.update(render(true)));
    expect(root.root.findByType("input")).toBe(editor);
    expect(root.root.findAllByProps({ role: "alert" }).length).toBeGreaterThan(0);
    expect(attempts).toBe(1);
  } finally {
    await act(async () => root?.unmount());
    await i18n.changeLanguage(language);
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
