import { fileURLToPath } from "node:url";
import { expect } from "@playwright/test";
import { readPerformanceEndpoint } from "pstdio/performance";
import { readPerformanceEndpointDescriptor, resolvePstdioPerformanceEndpoint } from "pstdio-paths";
import { test } from "../testing/packaged-fixture";
import {
  createPackagedHome,
  disposePackagedApp,
  launchPackagedApp,
  type PackagedApp,
  runPackagedCli,
} from "./packaged-app-helpers";
import { launchProject, type PerformanceSnapshot, readSnapshot, stopMonitoring } from "./packaged-performance-helpers";

// Whole-case allowance includes cold project/tool preparation and owned cleanup (PS-1232).
test.setTimeout(120_000);

test("a local extension control highlights workbench renders and releases the canvas", async () => {
  let app: PackagedApp | null = null;
  try {
    const source = fileURLToPath(new URL("../../../../packages/e2e/src/fixtures/render-highlights", import.meta.url));
    ({ app } = await launchProject("Workbench highlights", {
      monitoring: true,
      extraExtension: { installName: "render-highlights", source },
      // Cold fixture setup prepares the render-highlights guest alongside Home.
      homeReadyTimeoutMs: 15_000,
    }));
    const toggle = app.page.frameLocator('iframe[title="Render highlight control"]').getByRole("button", {
      name: "Highlight workbench renders",
    });
    const canvas = app.page.locator("canvas[data-react-scan]");
    // The desktop snapshot can exist before this workbench starts reporting frames.
    await expect.poll(async () => (await readSnapshot(app!.page))?.frameRate.length ?? 0).toBeGreaterThan(0);
    await expect(canvas).toHaveCount(0);
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    // Opening search commits a visible update in the workbench React tree.
    await app.page.getByRole("option", { name: "Search", exact: true }).click();
    await expect(app.page.getByRole("dialog")).toBeVisible();
    await expect
      .poll(() =>
        canvas.evaluate((element: HTMLCanvasElement) => {
          const context = element.getContext("2d")!;
          const pixels = context.getImageData(0, 0, element.width, element.height).data;
          return pixels.some((value, index) => index % 4 === 3 && value > 0);
        }),
      )
      .toBe(true);
    await app.page.keyboard.press("Escape");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(canvas).toHaveCount(0);
  } finally {
    await disposePackagedApp(app);
  }
});

test("Windows diagnostics work independently of PATH", async () => {
  test.skip(process.platform !== "win32", "Windows permission tools");
  const home = createPackagedHome();
  let app: PackagedApp | null = null;
  try {
    app = await launchPackagedApp(home, { PATH: home, PSTDIO_DEFAULT_EXTENSIONS: "[]" });
    await app.page.evaluate(async () => {
      const desktop = (
        window as unknown as {
          promptStudioDesktop: { setPerformanceMonitoring: (enabled: boolean) => Promise<unknown> };
        }
      ).promptStudioDesktop;
      await desktop.setPerformanceMonitoring(true);
    });
    await expect.poll(() => readSnapshot(app!.page)).not.toBeNull();
    expect((await runPackagedCli(home, ["performance"])).exitCode).toBe(0);
  } finally {
    await disposePackagedApp(app);
  }
});

test("shares the performance snapshot with people and agents until monitoring stops", async () => {
  let app: PackagedApp | null = null;
  try {
    // Cold webview preparation can continue after the project tab opens.
    ({ app } = await launchProject("Shared snapshot", { monitoring: true, homeReadyTimeoutMs: 15_000 }));

    // Wait for the first live workbench sample without polling the browser bridge during startup.
    const endpoint = resolvePstdioPerformanceEndpoint({ env: { PSTDIO_HOME: app.home } });
    await expect
      .poll(
        async () => {
          try {
            if (!readPerformanceEndpointDescriptor(endpoint)) return;
          } catch (error) {
            // The desktop can still be writing the descriptor during the first poll.
            if (error instanceof SyntaxError) return;
            throw error;
          }
          const snapshot = (await readPerformanceEndpoint(endpoint, 5_000)) as PerformanceSnapshot | null;
          return snapshot?.processes.map(({ role }) => role);
        },
        { message: "Waiting for the desktop to publish a live workbench sample", timeout: 10_000 },
      )
      .toContain("workbench");

    // A person and an agent read the same local snapshot through their own interface.
    await expect
      .poll(async () => (await readSnapshot(app!.page))?.processes.map((process) => process.role))
      .toContain("workbench");
    const agent = await runPackagedCli(app.home, ["performance"]);
    expect(agent.exitCode).toBe(0);
    expect((JSON.parse(agent.stdout) as PerformanceSnapshot).processes.map((p) => p.role)).toContain("workbench");

    await stopMonitoring(app.page);
    const stopped = await runPackagedCli(app.home, ["performance"]);
    expect(stopped.exitCode).not.toBe(0);
    expect(stopped.stdout).toBe("");
  } finally {
    await disposePackagedApp(app);
  }
});
