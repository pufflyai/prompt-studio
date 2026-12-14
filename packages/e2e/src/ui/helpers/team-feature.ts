import { test as base, expect } from "@playwright/test";

const teamTest = (managed: boolean) =>
  base.extend({
    page: async ({ page, request }, use) => {
      const response = await request.get("/v1/settings");
      expect(response.ok()).toBe(true);
      const { teams_enabled, managed_extensions_enabled } = await response.json();
      const set = async (teams: boolean, extensions: boolean) => {
        const result = await request.patch("/v1/settings", {
          data: { teams_enabled: teams, managed_extensions_enabled: extensions },
        });
        expect(result.ok()).toBe(true);
      };
      try {
        await set(true, managed);
        await use(page);
      } finally {
        await set(teams_enabled, managed_extensions_enabled);
      }
    },
  });

export const test = teamTest(false);
export const managedTest = teamTest(true);
