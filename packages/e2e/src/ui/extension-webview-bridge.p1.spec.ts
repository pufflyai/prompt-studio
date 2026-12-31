import type { CDPSession } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { installProjectFixture } from "../scripts/fixture-test";
import { expect, test } from "../scripts/webview-test";
import { uiOrigin } from "../ui-server";
import { deleteAllProjects } from "./helpers/session-follow-up";

// The script runs in a sandboxed frame next to the webview, like an HTML artifact or another
// extension would. It forges the rimless handshake and init calls that only the host may send.
const forgedHostScript = `
  const view = "export default { mount() { document.body.dataset.forged = 'mounted'; } };";
  const init = {
    moduleUrl: "data:text/javascript," + encodeURIComponent(view),
    styles: [],
    props: {},
    theme: "dark",
    themeVariables: {},
    extensionId: "forged",
  };
  for (let index = 0; index < parent.frames.length; index += 1) {
    const target = parent.frames[index];
    if (target === window) continue;
    target.postMessage({ action: "RIMLESS/HANDSHAKE_REPLY", connectionID: "forged", methodNames: [], schema: {} }, "*");
    target.postMessage(
      { action: "RIMLESS/RPC_REQUEST", callID: "forged-init", callName: "init", connectionID: "forged", args: [init] },
      "*",
    );
  }
  parent.postMessage({ forgedHostMessagesSent: true }, "*");
`;

const hostMessageListeners = async (cdp: CDPSession) => {
  const { result } = await cdp.send("Runtime.evaluate", { expression: "window" });
  const objectId = result.objectId as string;
  try {
    const { listeners } = await cdp.send("DOMDebugger.getEventListeners", { objectId });
    return listeners.filter((listener) => listener.type === "message").length;
  } finally {
    await cdp.send("Runtime.releaseObject", { objectId });
  }
};

test("host messages to a webview leave no listeners on the host window", async ({ page, request }) => {
  await deleteAllProjects(request);
  await page.goto("/");
  const picker = page.getByRole("dialog", { name: "Projects", exact: true }).last();
  await expect(picker).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const withoutWebviews = await hostMessageListeners(cdp);
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Webview bridge listeners" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  try {
    await installProjectFixture(request, "commandObserver", project.id, uiOrigin);
    await page.addInitScript((projectId: string) => {
      localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
    }, project.id);
    await page.goto(`/projects/${project.id}/extensions/test.webview-host/host`);
    const lab = page.frameLocator('iframe[title="Host page"]');
    const observer = page.frameLocator('iframe[title="Counter observer"]').getByLabel("Counter updates");
    await expect(observer).toHaveText("Waiting");
    const increment = lab.getByRole("button", { name: "Increment" });
    await expect(lab.getByText("0", { exact: true })).toBeVisible();

    await increment.click();
    await expect(lab.getByText("1", { exact: true })).toBeVisible();
    await expect(observer).toHaveText("Changed");
    const baseline = await hostMessageListeners(cdp);

    // The observer subscribes to refresh events but never executes commands.
    for (let counter = 2; counter <= 6; counter += 1) {
      await increment.click();
      await expect(lab.getByText(String(counter), { exact: true })).toBeVisible();
    }

    await expect(observer).not.toHaveAttribute("data-received-command");
    await expect.poll(() => hostMessageListeners(cdp)).toBeLessThanOrEqual(baseline);
    expect((await request.delete(`${uiOrigin}/v1/projects/${project.id}`)).ok()).toBe(true);
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect.poll(() => hostMessageListeners(cdp)).toBeLessThanOrEqual(withoutWebviews);
  } finally {
    await cdp.detach().catch(() => {});
    await request.delete(`${uiOrigin}/v1/projects/${project.id}`);
  }
});

test("status widgets keep receiving events when navigation leaves the workbench open", async ({ page, request }) => {
  await deleteAllProjects(request);
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Retained status widget" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  try {
    await installProjectFixture(request, "commandObserver", project.id, uiOrigin);
    const path = `/projects/${project.id}/extensions/test.webview-host/host`;
    await page.goto(path);
    const observer = page.frameLocator('iframe[title="Counter observer"]').getByLabel("Counter updates");
    const increment = page.frameLocator('iframe[title="Host page"]').getByRole("button", { name: "Increment" });
    await expect(observer).toHaveText("Waiting");
    await expect(observer).toBeVisible();
    await expect(increment).toBeVisible();
    const original = await observer.elementHandle();

    // Chromium runs beforeunload for the frames, but a 204 leaves the original document in place.
    await page.route("**/no-content", (route) => route.fulfill({ status: 204 }));
    await Promise.all([
      page.waitForResponse("**/no-content"),
      page.evaluate(() => window.location.assign("/no-content")),
    ]);
    await expect(page).toHaveURL(path);
    await expect(observer).toBeVisible();
    await increment.click();
    await expect(observer).toHaveText("Changed");
    expect(await observer.evaluate((node, initial) => node === initial, original)).toBe(true);
  } finally {
    await request.delete(`${uiOrigin}/v1/projects/${project.id}`);
  }
});

test("deleting a project releases the bridge while a webview is still loading", async ({ page, request }) => {
  await deleteAllProjects(request);
  await page.goto("/");
  await expect(page.getByRole("dialog", { name: "Projects", exact: true }).last()).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const withoutWebviews = await hostMessageListeners(cdp);
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Loading webview bridge" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  try {
    const runtimeUrl = /\/test\.webview-host\.view\.page\/runtime(?:\?|$)/;
    // A runtime document that never starts leaves its host connection waiting for a handshake.
    await page.route(runtimeUrl, (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
    await Promise.all([
      page.waitForResponse(runtimeUrl),
      page.goto(`/projects/${project.id}/extensions/test.webview-host/host`),
    ]);
    await expect(page.locator('iframe[title="Host page"]')).toHaveCount(1);

    expect((await request.delete(`${uiOrigin}/v1/projects/${project.id}`)).ok()).toBe(true);
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect.poll(() => hostMessageListeners(cdp)).toBeLessThanOrEqual(withoutWebviews);
  } finally {
    await cdp.detach().catch(() => {});
    await request.delete(`${uiOrigin}/v1/projects/${project.id}`);
  }
});

test("a webview ignores bridge messages from frames other than its host", async ({ page, request }) => {
  const response = await request.post(`${uiOrigin}/v1/projects`, {
    data: folderProjectInput({ name: "Webview bridge origin" }),
  });
  expect(response.ok()).toBe(true);
  const project = (await response.json()) as { id: string };
  try {
    await page.addInitScript((projectId: string) => {
      localStorage.setItem("dashboard-wb2:selected-project:global", projectId);
    }, project.id);
    await page.goto(`/projects/${project.id}/extensions/test.webview-host/host`);
    const lab = page.frameLocator('iframe[title="Host page"]');
    await expect(lab.getByRole("heading", { name: "Host contract" })).toBeVisible();

    await page.evaluate((script) => {
      const sent = new Promise<void>((resolve) => {
        window.addEventListener("message", (event) => {
          if ((event.data as { forgedHostMessagesSent?: boolean })?.forgedHostMessagesSent) resolve();
        });
      });
      const attacker = document.createElement("iframe");
      attacker.setAttribute("sandbox", "allow-scripts");
      attacker.srcdoc = `<script>${script}</script>`;
      document.body.appendChild(attacker);
      return sent;
    }, forgedHostScript);
    // The forged view mounts within milliseconds when the guest accepts it.
    await page.waitForTimeout(500);

    await expect(lab.locator("body")).not.toHaveAttribute("data-forged", "mounted");
    await expect(lab.getByRole("heading", { name: "Host contract" })).toBeVisible();
  } finally {
    await request.delete(`${uiOrigin}/v1/projects/${project.id}`);
  }
});
