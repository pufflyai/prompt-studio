import { expect, test } from "bun:test";
import { expect as browserExpect } from "@playwright/test";
import { withCloudProject } from "./packaged-cloud-project.fixture";
import { signInBrowser } from "./packaged-serve-helpers";
import { setupPackagedSmokeTests } from "./packaged-smoke-setup";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";

setupPackagedSmokeTests();
// Critical: Cloud owns sync/setup progress and every recovery action without blocking navigation.
test(
  "Cloud retries failed downloads and folder preparation from its status details",
  async () => {
    let completeRetry = () => {};
    const retryHeld = new Promise<void>((resolve) => {
      completeRetry = resolve;
    });
    let completeInitialSetup = () => {};
    const initialSetupHeld = new Promise<void>((resolve) => {
      completeInitialSetup = resolve;
    });
    await withCloudProject("recovery", async ({ b, project, page, second, phase }) => {
      try {
        const preparationResponses: number[] = [];
        const preparationRequests: string[] = [];
        let downloaded = false;
        // Cloud details reads the same status with an identity query, so match it too.
        await page.route(new RegExp(`/v1/account/projects/${project.id}/sync(\\?.*)?$`), async (route) => {
          if (downloaded) return route.continue();
          await route.fulfill({
            contentType: "application/json",
            body: JSON.stringify({ state: "needs-attention", offlineReady: false }),
          });
        });
        await page.route(`**/v1/account/projects/${project.id}/retry`, (route) =>
          route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({ error: "The sync retry failed." }),
          }),
        );
        // A local provider operation can become attached before it has a usable folder.
        // Keep either supported preparation retry pending, rather than assuming another /open.
        const setupPath = new RegExp(`/v1/projects/${project.id}/(open|retry-setup)$`);
        // The faked open failure never reaches the server, so report it where a recorded setup error appears.
        let setupFailed = false;
        await page.route(
          new RegExp(`/v1/projects/${project.id}/extensions/commands/[^/]*project-state/execute$`),
          async (route) => {
            // A late status read can outlive the runtime during cleanup.
            const response = await route.fetch().catch(() => undefined);
            if (!response) return route.abort().catch(() => {});
            if (!setupFailed) return route.fulfill({ response });
            const body = await response.json();
            const value = { state: "failed", error: "The project folder could not be created." };
            await route.fulfill({ response, json: { ...body, outcome: { ...body.outcome, value } } });
          },
        );
        await page.route(setupPath, async (route) => {
          const operation = new URL(route.request().url()).pathname.split("/").at(-1)!;
          preparationRequests.push(operation);
          console.info(`Cloud preparation request: ${operation}`);
          if (preparationRequests.length === 1) {
            expect(operation).toBe("open");
            await initialSetupHeld;
            setupFailed = true;
            await route.fulfill({
              status: 500,
              contentType: "application/json",
              body: JSON.stringify({ error: "The project folder could not be created." }),
            });
            return;
          }
          setupFailed = false;
          await retryHeld;
          await route.continue();
        });
        page.on("request", (request) => {
          const path = new URL(request.url()).pathname;
          if (path.includes(project.id) && /\/(sync|retry|open|retry-setup)$/.test(path))
            console.info(`Cloud recovery request: ${request.method()} ${path}`);
        });
        page.on("response", (response) => {
          const path = new URL(response.url()).pathname;
          if (setupPath.test(path)) preparationResponses.push(response.status());
          if (path.includes(project.id) && /\/(sync|retry|open|retry-setup)$/.test(path))
            console.info(`Cloud recovery response: ${response.request().method()} ${path} ${response.status()}`);
        });
        await signInBrowser(page, { origin: second.baseUrl, token: second.descriptor.token });
        await page
          .getByRole("dialog", { name: "Projects", exact: true })
          .getByRole("option", { name: "Cloud recovery", exact: true })
          .click();
        phase("project selected");
        const status = page.frameLocator('iframe[title="Prompt Studio Cloud"]').getByTestId("cloud-status-item");
        const detailsFrame = page.locator('iframe[title="Cloud details"]');
        const details = detailsFrame.contentFrame();
        const openDetails = async () => {
          await page.locator("footer").getByRole("button", { name: "Prompt Studio Cloud", exact: true }).click();
          await detailsFrame.click({ trial: true });
        };
        await openDetails();
        await details
          .getByRole("button", { name: "Retry sync", exact: true })
          // Fail inside the test allowance so the popover state is printed.
          .click({ timeout: 10_000 })
          .catch(async (error: unknown) => {
            console.error("Cloud recovery sync details:", await details.locator("body").innerText());
            throw error;
          });
        await browserExpect(details.getByText("The sync retry failed.", { exact: false })).toBeVisible();
        phase("sync retry failure checked; release download");
        downloaded = true;
        // The downloaded project can prepare its managed folder when the Cloud catalog is offline.
        // The online folder picker is covered by the two-device onboarding test.
        await page.route(/\/v1\/account\/projects(?:\?.*)?$/, (route) => route.abort("internetdisconnected"));
        await page.reload();
        await browserExpect.poll(() => preparationRequests).toEqual(["open"]);
        await browserExpect(status).toHaveText("Preparing project");
        phase("initial setup pending; release failure");
        completeInitialSetup();
        await browserExpect.poll(() => preparationResponses).toEqual([500]);
        await openDetails();
        await details
          .getByRole("button", { name: "Retry setup", exact: true })
          .click({ timeout: 10_000 })
          .catch(async (error: unknown) => {
            console.error("Cloud preparation details:", await details.locator("body").innerText());
            throw error;
          });
        await browserExpect
          .poll(() => preparationRequests)
          .toHaveLength(2)
          .catch(async (error: unknown) => {
            console.error("Cloud recovery retry details:", await details.locator("body").innerText());
            throw error;
          });
        // The held retry never reaches the server, so the status refreshes only once it completes.
        phase("setup retry pending; release success");
        completeRetry();
        await browserExpect.poll(() => preparationResponses).toEqual([500, 200]);
        expect((await b.projects.folder(project.id)).path).toBeTruthy();
        await browserExpect(status).toHaveText("Synced");
        await page.locator("footer").getByRole("button", { name: "Prompt Studio Cloud", exact: true }).click();
        phase("project folder opened");
      } finally {
        completeInitialSetup();
        completeRetry();
      }
    });
  },
  PACKAGED_TEST_TIMEOUT,
);
