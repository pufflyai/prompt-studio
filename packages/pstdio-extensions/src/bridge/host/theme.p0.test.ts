import { describe, expect, test } from "bun:test";
import { collectThemeStyleRules, resolveActiveTheme } from "./theme";

const withDocumentElement = (attributes: Record<string, string>, run: () => void) => {
  const previousDocument = globalThis.document;

  globalThis.document = {
    documentElement: {
      getAttribute: (name: string) => attributes[name] ?? null,
    },
  } as never;

  try {
    run();
  } finally {
    globalThis.document = previousDocument;
  }
};

describe("resolveActiveTheme", () => {
  test("uses the frame's scoped color mode while another workbench owns the document", () => {
    withDocumentElement({ "data-color-mode": "light" }, () => {
      const root = { getAttribute: (name: string) => (name === "data-theme" ? "pstdio-dark" : "dark") };
      expect(resolveActiveTheme("light", root as HTMLElement)).toBe("dark");
    });
  });
  test("uses Chakra color mode when data-theme stores a preference id", () => {
    withDocumentElement({ "data-theme": "pstdio-dark", "data-color-mode": "dark" }, () => {
      expect(resolveActiveTheme("light")).toBe("dark");
    });
  });

  test("keeps direct light and dark theme values working", () => {
    withDocumentElement({ "data-theme": "dark", "data-color-mode": "light" }, () => {
      expect(resolveActiveTheme("light")).toBe("dark");
    });
  });
});

describe("collectThemeStyleRules", () => {
  const rule = (cssText: string, extra: Record<string, unknown> = {}) => ({ cssText, ...extra });
  const list = (...rules: unknown[]) => rules as unknown as CSSRuleList;

  test("copies the rules that read a theme flag, including ones inside layers", () => {
    const bevel = rule(
      "@container style(--chakra-uiCore-buttonBorderStyle: outset) { .chakra-button { border-width: 2px } }",
      {
        conditionText: "style(--chakra-uiCore-buttonBorderStyle: outset)",
      },
    );
    const thick = rule("@container style(--chakra-pstdio-thick-borders: on) { .x { } }", {
      conditionText: "style(--chakra-pstdio-thick-borders: on)",
    });
    const sizeQuery = rule("@container (min-width: 400px) { .y { } }", { conditionText: "(min-width: 400px)" });
    const plain = rule(".chakra-button { color: red }", { selectorText: ".chakra-button" });
    const layer = rule("@layer base { ... }", { cssRules: list(bevel, plain, sizeQuery) });
    const order = rule("@layer reset, base, tokens, recipes;", { nameList: ["reset", "base", "tokens", "recipes"] });
    const doc = {
      styleSheets: [
        { cssRules: list(order, layer, thick, order) },
        {
          get cssRules(): CSSRuleList {
            throw new Error("cross-origin");
          },
        },
      ],
    } as unknown as Document;

    // The host's layer order leads, so the copied `base` layer cannot move ahead of the webview's `reset`.
    expect(collectThemeStyleRules(doc)).toBe(`${order.cssText}\n@layer base {\n${bevel.cssText}\n}\n${thick.cssText}`);
    expect(collectThemeStyleRules({ styleSheets: [{ cssRules: list(order, plain) }] } as unknown as Document)).toBe("");
  });
});
