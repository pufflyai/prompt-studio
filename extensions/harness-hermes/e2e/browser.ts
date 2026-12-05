import { join } from "node:path";
import { pcRoot } from "./setup";

/** Redeem a single-use browser session in the installed dashboard. */
export async function openSupervisor(origin: string, token: string, projectId: string) {
  const { chromium } = await import(join(pcRoot, "node_modules/playwright/index.mjs"));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    const response = await fetch(`${origin}/runtime/browser-login`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`Cannot sign into the test dashboard: ${response.status}`);
    const url = new URL((await response.json()).url);
    url.pathname = `/projects/${projectId}/extensions/pstdio.harness-hermes/hermes`;
    await page.goto(url.href, { waitUntil: "domcontentloaded" });
    const frame = page.frameLocator('iframe[title="Supervisor"]');
    await frame.getByRole("button", { name: "Local Hermes", exact: true }).waitFor({ timeout: 60_000 });
    return {
      async connect(name: string) {
        await frame.getByRole("button", { name, exact: true }).click();
        await frame
          .getByRole("status")
          .filter({ hasText: `Connected to ${name}` })
          .waitFor();
      },
      close: () => browser.close(),
    };
  } catch (error) {
    await browser.close();
    throw error;
  }
}
