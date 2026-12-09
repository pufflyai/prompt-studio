import { expect, test } from "bun:test";
import { webviewScope } from "./webview-owned-preferences";

test("project and device choices use the view's project, and a device choice can't name another project", () => {
  expect(webviewScope({ scope: "device" }, "a")).toEqual({ scope: "device", scopeId: "a" });
  expect(webviewScope({ scope: "device", scopeId: "a" }, "a")).toEqual({ scope: "device", scopeId: "a" });
  expect(() => webviewScope({ scope: "device", scopeId: "b" }, "a")).toThrow("this view's project");
  // A view without a project has no device values to reach.
  expect(() => webviewScope({ scope: "device", scopeId: "b" }, undefined)).toThrow("this view's project");
  // Explicit project ids keep working as before.
  expect(webviewScope({ scope: "project", scopeId: "b" }, "a")).toEqual({ scope: "project", scopeId: "b" });
  expect(webviewScope({ scope: "user" }, "a")).toEqual({ scope: "user", scopeId: undefined });
});
