import { afterEach, beforeEach, expect, test } from "bun:test";
import { EnvironmentProvider } from "@chakra-ui/react";
import { AlertMessage, useThemePreference } from "@pstdio/ui";
import type { ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { WorkbenchThemeProvider } from "@/workbench/public/react";
import type { WorkbenchStorageLike } from "@/workbench/public/storage";
import { DashboardErrorBoundary } from "./dashboard-error-boundary";

const names = ["IS_REACT_ACT_ENVIRONMENT", "window"] as const;
const originals = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
const define = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
const root = Object.assign(new EventTarget(), {
  nodeType: 9,
  defaultView: new EventTarget(),
  getElementById: () => null,
  body: { nodeType: 1, children: [] },
  getRootNode: () => root,
}) as unknown as Document;
const reported: string[] = [];
let tree: ReactTestRenderer | undefined;

beforeEach(() => {
  define("IS_REACT_ACT_ENVIRONMENT", true);
  reported.length = 0;
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = undefined;
  for (const [name, original] of originals) {
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const show = (children: ReactNode) =>
  act(async () => {
    const dashboard = (
      <EnvironmentProvider value={root}>
        <DashboardErrorBoundary onError={(error) => reported.push(error.message)}>{children}</DashboardErrorBoundary>
      </EnvironmentProvider>
    );
    if (tree) tree.update(dashboard);
    else tree = create(dashboard);
  });

test("a workbench inside the dashboard keeps its mode's default theme and its extension themes", async () => {
  define("window", new EventTarget());
  const saved = new Map([["theme-preference", "pstdio-light"]]);
  const storage: WorkbenchStorageLike = {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => void saved.set(key, value),
    removeItem: (key) => void saved.delete(key),
  };
  let theme!: ReturnType<typeof useThemePreference>;
  const Probe = () => {
    theme = useThemePreference();
    return null;
  };
  // The props that Workbench derives from its active mode.
  const enter = (mode?: { id: string; defaultTheme: string }) =>
    show(
      <WorkbenchThemeProvider
        themeStorage={storage}
        themePreferences={[
          { id: "pstdio-light", mode: "light" },
          { id: "pstdio-dark", mode: "dark" },
          { id: "lab.paper", mode: "dark" },
        ]}
        defaultThemePreference={mode?.defaultTheme}
        preferenceScope={mode?.id}
      >
        <Probe />
      </WorkbenchThemeProvider>,
    );
  const notes = { id: "lab.notes", defaultTheme: "lab.paper" };

  await enter(notes);
  expect(theme.themePreference).toBe("lab.paper");
  await enter();
  expect(theme.themePreference).toBe("pstdio-light");
  await enter(notes);
  await act(async () => theme.setThemePreference("pstdio-dark"));
  await enter();
  expect(theme.themePreference).toBe("pstdio-light");
  await enter(notes);
  expect(theme.themePreference).toBe("pstdio-dark");
});

test("the error screen has its own theme and retries the dashboard", async () => {
  let broken = true;
  const Dashboard = () => {
    if (broken) throw new Error("Render failed");
    return <main>Ready</main>;
  };
  await show(<Dashboard />);
  expect(reported).toEqual(["Render failed"]);
  const alert = tree!.root.findByType(AlertMessage).props;
  expect(alert.children).toBe("Render failed");
  broken = false;
  await act(async () => alert.endElement.props.onClick());
  expect(tree!.root.findByType("main").children).toEqual(["Ready"]);
});
