import { describe, expect, test } from "bun:test";
import {
  applyThemePreference,
  applyThemePreferenceToElement,
  type ThemePreferenceOption,
} from "./apply-theme-preference";

const createFakeElement = () => {
  const attributes = new Map<string, string>();
  const styleValues = new Map<string, string>();
  const classes = new Set<string>();

  let writes = 0;
  return {
    writes: () => writes,
    classList: {
      contains: (name: string) => classes.has(name),
      add: (...names: string[]) => {
        for (const name of names) classes.add(name);
      },
      remove: (...names: string[]) => {
        for (const name of names) classes.delete(name);
      },
    },
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    style: {
      colorScheme: "",
      getPropertyValue: (name: string) => styleValues.get(name) ?? "",
      removeProperty: (name: string) => {
        writes++;
        styleValues.delete(name);
      },
      setProperty: (name: string, value: string) => {
        writes++;
        styleValues.set(name, value);
      },
    },
  };
};

const applyTheme = (theme: ThemePreferenceOption) => {
  const root = createFakeElement();
  const body = createFakeElement();
  const previousDocument = globalThis.document;
  globalThis.document = { documentElement: root, body } as never;

  try {
    applyThemePreference(theme.id, [theme]);
    return root;
  } finally {
    globalThis.document = previousDocument;
  }
};

describe("applyThemePreference", () => {
  test("registering themes leaves unchanged surface colors in place and applies edits to the selected theme", () => {
    const root = createFakeElement();
    const theme = { id: "lab", mode: "light", tokens: { "colors.fg": "red", "colors.bg": "white" } } as const;
    const apply = (tokens: Record<string, string>) =>
      applyThemePreferenceToElement(root as never, theme.id, [{ ...theme, tokens }]);

    apply(theme.tokens);
    const writes = root.writes();
    apply({ ...theme.tokens });
    expect(root.writes()).toBe(writes);
    apply({ "colors.fg": "blue" });
    expect(root.style.getPropertyValue("--chakra-colors-fg")).toBe("blue");
    expect(root.style.getPropertyValue("--chakra-colors-bg")).toBe("");
    expect(root.style.getPropertyValue("--chakra-colors-bg-active")).toBe("");
  });

  test("reapplying a theme restores the selected mode and classes after a surface update", () => {
    const root = createFakeElement();
    const apply = () => applyThemePreferenceToElement(root as never, "pstdio-dark");
    apply();
    root.classList.remove("theme-pstdio-dark", "dark");
    root.classList.add("light", "surface");
    apply();
    expect(root.classList.contains("dark")).toBe(true);
    expect(root.classList.contains("theme-pstdio-dark")).toBe(true);
    expect(root.classList.contains("light")).toBe(false);
    expect(root.classList.contains("surface")).toBe(true);

    root.style.colorScheme = "light";
    apply();
    expect(root.style.colorScheme).toBe("dark");
  });

  test("mixes the pressed color from the theme surface when the theme leaves it out", () => {
    const root = applyTheme({
      id: "lab.kiln",
      mode: "dark",
      tokens: { "colors.bg": "#25272b", "colors.fg": "#e7e9ec" },
    });

    expect(root.style.getPropertyValue("--chakra-colors-bg-active")).toMatch(
      /^color-mix\(in srgb, var\(--chakra-colors-fg\) \d+%, var\(--chakra-colors-bg\)\)$/,
    );
  });

  test("keeps the pressed color a theme defines", () => {
    const root = applyTheme({
      id: "lab.dracula",
      mode: "dark",
      tokens: { "colors.bg": "#282a36", "colors.bg.active": "#565a6d" },
    });

    expect(root.style.getPropertyValue("--chakra-colors-bg-active")).toBe("#565a6d");
  });

  test("keeps the default pressed color for a theme that keeps the default surface", () => {
    const root = applyTheme({ id: "lab.accent", mode: "light", tokens: { "colors.border.accent": "#66d9ef" } });

    expect(root.style.getPropertyValue("--chakra-colors-bg-active")).toBe("");
  });

  test("removes the mixed pressed color when the theme changes", () => {
    const root = createFakeElement();
    const body = createFakeElement();
    const previousDocument = globalThis.document;
    globalThis.document = { documentElement: root, body } as never;

    try {
      applyThemePreference("lab.kiln", [{ id: "lab.kiln", mode: "dark", tokens: { "colors.bg": "#25272b" } }]);
      applyThemePreference("pstdio-light");

      expect(root.style.getPropertyValue("--chakra-colors-bg-active")).toBe("");
      expect(body.style.getPropertyValue("--chakra-colors-bg-active")).toBe("");
    } finally {
      globalThis.document = previousDocument;
    }
  });

  test("removes custom token variables when a previous theme disappears from preferences", () => {
    const root = createFakeElement();
    const body = createFakeElement();
    const previousDocument = globalThis.document;
    globalThis.document = { documentElement: root, body } as never;

    const extensionTheme = {
      id: "lab.monokai",
      mode: "dark",
      tokens: { "colors.bg": "#272822" },
    } satisfies ThemePreferenceOption;

    try {
      applyThemePreference("lab.monokai", [extensionTheme]);
      expect(root.style.getPropertyValue("--chakra-colors-bg")).toBe("#272822");

      applyThemePreference("pstdio-light");

      expect(root.style.getPropertyValue("--chakra-colors-bg")).toBe("");
      expect(body.style.getPropertyValue("--chakra-colors-bg")).toBe("");
    } finally {
      globalThis.document = previousDocument;
    }
  });

  test("applies a theme's shape as Chakra variables and removes them on the next theme", () => {
    const root = createFakeElement();
    const body = createFakeElement();
    const previousDocument = globalThis.document;
    globalThis.document = { documentElement: root, body } as never;

    const retro = {
      id: "lab.retro",
      mode: "light",
      tokens: { "colors.bg": "#C0C0C0", "uiCore.radius": "0", "uiCore.buttonBorderStyle": "outset" },
    } satisfies ThemePreferenceOption;

    try {
      applyThemePreference("lab.retro", [retro]);
      // Webviews receive every `--chakra-*` variable of the root, so the shape reaches them too.
      expect(root.style.getPropertyValue("--chakra-radii-md")).toBe("0px");
      expect(root.style.getPropertyValue("--chakra-uiCore-buttonBorderStyle")).toBe("outset");

      applyThemePreference("pstdio-light");

      expect(root.style.getPropertyValue("--chakra-radii-md")).toBe("");
      expect(root.style.getPropertyValue("--chakra-uiCore-buttonBorderStyle")).toBe("");
    } finally {
      globalThis.document = previousDocument;
    }
  });

  test("keeps the dot of half-step token names, as Chakra names those variables", () => {
    const root = applyTheme({
      id: "dotted",
      title: "Dotted",
      mode: "light",
      tokens: { "spacing.3.5xl": "3rem", "spacing.0.5": "1px", "colors.gray.500": "#777" },
    });

    expect(root.style.getPropertyValue("--chakra-spacing-3.5xl")).toBe("3rem");
    expect(root.style.getPropertyValue("--chakra-spacing-0.5")).toBe("1px");
    expect(root.style.getPropertyValue("--chakra-colors-gray-500")).toBe("#777");
  });
});
