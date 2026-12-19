import { describe, expect, test } from "bun:test";
import { createThemeApplier } from "./apply-theme";

const fakeDocument = () => {
  const properties = new Map<string, string>();
  const classes = new Set<string>();
  const attributes = new Map<string, string>();
  const head: { id: string; textContent: string | null }[] = [];
  const doc = {
    documentElement: {
      classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) },
      setAttribute: (name: string, value: string) => attributes.set(name, value),
      style: {
        colorScheme: "",
        setProperty: (name: string, value: string) => properties.set(name, value),
        removeProperty: (name: string) => properties.delete(name),
      },
    },
    head: { appendChild: (element: { id: string; textContent: string | null }) => head.push(element) },
    getElementById: (id: string) => head.find((element) => element.id === id) ?? null,
    createElement: () => ({ id: "", textContent: null }),
  };
  return { doc: doc as unknown as Document, properties, classes, attributes, head };
};

describe("createThemeApplier", () => {
  test("drops the previous theme's variables when the next theme leaves them out", () => {
    const { doc, properties, classes, attributes } = fakeDocument();
    const apply = createThemeApplier(doc);

    apply("light", { "--chakra-colors-bg": "#C0C0C0", "--chakra-uiCore-buttonBorderStyle": "outset", other: "x" });
    expect(properties.get("--chakra-uiCore-buttonBorderStyle")).toBe("outset");
    expect(properties.has("other")).toBe(false);

    apply("dark", { "--chakra-colors-bg": "#140C24" });
    expect(Object.fromEntries(properties)).toEqual({ "--chakra-colors-bg": "#140C24" });
    expect([...classes]).toEqual(["dark"]);
    expect(attributes.get("data-theme")).toBe("dark");
  });

  test("keeps one style element with the host's latest theme rules", () => {
    const { doc, head } = fakeDocument();
    const apply = createThemeApplier(doc);

    apply("light", {}, "@layer base { .a {} }");
    apply("light", {}, undefined);
    expect(head.map((element) => element.textContent)).toEqual(["@layer base { .a {} }"]);
    apply("dark", {}, "");
    expect(head.map((element) => element.textContent)).toEqual([""]);
  });
});
