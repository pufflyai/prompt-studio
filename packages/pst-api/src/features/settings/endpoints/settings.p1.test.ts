import { describe, expect } from "bun:test";
import { testProjectHome } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";

const testSettings = (name: string, run: (context: EndpointApp) => Promise<void>) =>
  testProjectHome(name, async ({ open, root }) => {
    const previous = process.env.HOME;
    process.env.HOME = root;
    try {
      const context = await open();
      try {
        await context.startupSettled;
        await run(context);
      } finally {
        await context.close();
      }
    } finally {
      if (previous === undefined) delete process.env.HOME;
      else process.env.HOME = previous;
    }
  });
describe("/v1/settings", () => {
  testSettings("gets default global settings", async (context) => {
    const response = await context.app.request("/v1/settings");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      teams_enabled: false,
      managed_extensions_enabled: false,
      sessions_widget_enabled: false,
    });
  });
});

for (const flag of ["managed_extensions_enabled", "teams_enabled", "sessions_widget_enabled"])
  testSettings(`keeps ${flag} independent of other settings`, async (context) => {
    const patch = (body: unknown) =>
      context.app.request("/v1/settings", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const invalid = await patch({ [flag]: "true" });
    expect(invalid.status).toBe(400);
    const before = (await (await context.app.request("/v1/settings")).json()) as Record<string, unknown>;
    const response = await patch({ [flag]: true });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...before, [flag]: true });
    expect(await (await context.app.request("/v1/settings")).json()).toEqual({ ...before, [flag]: true });
  });
