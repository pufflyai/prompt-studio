import { expect, test } from "bun:test";
import {
  keepSubmittedLabelsIn,
  rememberSubmittedLabel,
  submittedLabel,
  type WorkbenchCore,
} from "@/workbench/public/index";
import { targetVisible } from "./desktop-notifications";

test("unknown, changed and invalid labels are excluded from desktop copy", () => {
  expect(submittedLabel("session", "s", "user prompt")).toBeUndefined();
  rememberSubmittedLabel("session", "s", "Renamed");
  expect(submittedLabel("session", "s", "Renamed")).toBe("Renamed");
  expect(submittedLabel("session", "s", "Changed")).toBeUndefined();
  rememberSubmittedLabel("project", "p", "first\nsecond");
  expect(submittedLabel("project", "p", "first\nsecond")).toBeUndefined();
});
test("verified labels survive a new window without storing their text", () => {
  let saved: string | null = null;
  const store = {
    getItem: () => saved,
    setItem: (_key: string, value: string) => {
      saved = value;
    },
  };
  keepSubmittedLabelsIn(store);
  rememberSubmittedLabel("session", "other", "My label");
  expect(saved).not.toContain("My label");
  keepSubmittedLabelsIn({ ...store });
  expect(submittedLabel("session", "other", "My label")).toBe("My label");
  expect(submittedLabel("session", "other", "Changed")).toBeUndefined();
  keepSubmittedLabelsIn(undefined);
});
test("only the shown resource in a visible pane or page suppresses an alert", () => {
  const signal = { kind: "success" as const, id: "e", sessionId: "s", projectId: "p" };
  const resource = { type: "session", id: "s", projectId: "p" };
  const overlay = { visible: true, widgets: [] as object[] };
  const side = { visible: true, activeWidgetId: "a", widgets: [{ widgetId: "a", resource }] };
  const main = { visible: true, widgets: [] };
  const page = { location: { resource: undefined as typeof resource | undefined } };
  const fullscreen = { active: false, sideOpen: false };
  const workbench = {
    fullscreen: { store: { getState: () => fullscreen } },
    layout: { getLayout: () => ({ regions: { overlay, side, main } }) },
    pages: { store: { getState: () => page } },
  } as unknown as WorkbenchCore;
  expect(targetVisible(workbench, signal)).toBe(true);
  fullscreen.active = true;
  expect(targetVisible(workbench, signal)).toBe(false);
  fullscreen.sideOpen = true;
  expect(targetVisible(workbench, signal)).toBe(true);
  fullscreen.active = false;
  side.activeWidgetId = "b";
  expect(targetVisible(workbench, signal)).toBe(false);
  side.activeWidgetId = "a";
  side.visible = false;
  expect(targetVisible(workbench, signal)).toBe(false);
  page.location.resource = resource;
  expect(targetVisible(workbench, signal)).toBe(true);
  overlay.widgets.push({});
  expect(targetVisible(workbench, signal)).toBe(false);
});
