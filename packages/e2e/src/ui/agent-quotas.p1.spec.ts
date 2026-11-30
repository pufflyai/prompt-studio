import { folderProjectInput } from "../helpers/folder-project";
import { expect, test } from "../scripts/session-test";

test("the quota popover expands in place and keeps all harnesses reachable", async ({ page, request }) => {
  const response = await request.post("/v1/projects", { data: folderProjectInput({ name: "Agent quotas" }) });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  const now = Date.now();
  const providers = [
    {
      id: "harness-codex",
      label: "Codex",
      short: "Codex",
      status: "available",
      checkedAt: new Date(now).toISOString(),
      limits: [
        {
          id: "five_hour",
          label: "5-hour window",
          remainingPercent: 18,
          windowMinutes: 300,
          resetsAt: new Date(now + 45 * 60_000).toISOString(),
        },
      ],
    },
    {
      id: "harness-claude-code",
      label: "Claude Code",
      short: "Claude",
      status: "unavailable",
      checkedAt: new Date(now).toISOString(),
      limits: [],
    },
  ];
  await page.route("**/extensions/commands/pstdio.agent-quotas.command.quotas/execute", (route) =>
    route.fulfill({ json: { outcome: { ok: true, value: providers } } }),
  );

  await page.setViewportSize({ width: 1024, height: 640 });
  await page.goto(`/projects/${project.id}`);
  await page.locator("footer").getByRole("button", { name: "Agent quotas", exact: true }).click();
  const popover = page.getByRole("dialog", { name: "Agent quotas", exact: true });
  const frame = popover.frameLocator("iframe");
  const reading = frame.getByRole("progressbar", { name: "5-hour window" });
  await expect(reading).toHaveAttribute("aria-valuenow", "18");
  await expect(frame.getByText("At risk", { exact: true })).toBeVisible();
  await expect(frame.getByText("Claude Code", { exact: true })).toBeVisible();

  const toggle = frame.getByRole("button", { name: "Detailed view" });
  const originalHeight = (await popover.boundingBox())!.height;
  await toggle.focus();
  await toggle.press("Enter");
  await expect.poll(async () => (await popover.boundingBox())!.height).toBeGreaterThan(originalHeight);
  await expect(frame.getByLabel("Codex 5-hour window quota history, percentage used")).toBeVisible();
  await expect(frame.getByRole("progressbar")).toHaveCount(0);
  await page.setViewportSize({ width: 1024, height: 420 });
  await frame.getByText("Claude Code", { exact: true }).scrollIntoViewIfNeeded();
  await expect(frame.getByText("Claude Code", { exact: true })).toBeInViewport();
  const viewport = frame.locator('[data-scope="scroll-area"][data-part="viewport"]');
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(frame.getByRole("button", { name: "Overview" })).toBeInViewport();
  await frame.getByRole("button", { name: "Overview" }).click();
  await expect(frame.getByLabel("Codex 5-hour window quota history, percentage used")).toHaveCount(0);
  await expect(reading).toHaveAttribute("aria-valuenow", "18");
});

test("switching sessions keeps the last quota reading and a stable status widget while loading", async ({
  page,
  request,
}) => {
  const harness = "pstdio.workbench-fixture.harness.fake";
  const created = await request.post("/v1/projects", {
    data: folderProjectInput({ name: "Contextual quotas", agents: [harness] }),
  });
  expect(created.ok()).toBe(true);
  const { id: projectId } = await created.json();
  const started = await request.post("/v1/sessions", {
    data: { project_id: projectId, title: "Quota context session", prompt: "", agent: harness },
  });
  expect(started.ok()).toBe(true);
  const session = await started.json();
  const allowResponse = Promise.withResolvers<void>();
  await page.route("**/extensions/commands/pstdio.agent-quotas.command.status/execute", async (route) => {
    const isNewSession = route.request().postDataJSON()?.params?.sessionId === session.id;
    if (isNewSession) {
      await allowResponse.promise;
    }
    const reading = isNewSession
      ? { id: "harness-open-code", label: "OpenCode", short: "OpenCode", remainingPercent: 4 }
      : { id: "harness-claude-code", label: "Claude Code", short: "Claude", remainingPercent: 68 };
    await route.fulfill({
      json: {
        outcome: {
          ok: true,
          value: {
            options: [],
            selected: {
              id: reading.id,
              label: reading.label,
              short: reading.short,
              status: "available",
              checkedAt: new Date().toISOString(),
              limits: [{ id: "five_hour", label: "5-hour window", remainingPercent: reading.remainingPercent }],
            },
          },
        },
      },
    });
  });

  await page.goto(`/projects/${projectId}/extensions/pstdio.session-browser/conversations`);
  const meterFrame = page.locator('footer iframe[title="Agent quotas"]');
  const button = meterFrame.contentFrame().getByRole("button");
  await expect(button).toHaveAttribute("aria-label", /^Claude Code/);
  const initialFrame = await meterFrame.elementHandle();
  const width = (await button.boundingBox())!.width;
  try {
    await Promise.all([
      page.waitForRequest(
        (request) =>
          request.url().includes("/extensions/commands/pstdio.agent-quotas.command.status/execute") &&
          request.postDataJSON()?.params?.sessionId === session.id,
        { timeout: 15_000 },
      ),
      page.getByRole("option", { name: "Quota context session", exact: true }).click(),
    ]);
    await expect(button).toHaveAttribute("aria-busy", "true");
    await expect(button).toHaveAttribute("aria-label", /^Claude Code/);
    expect((await button.boundingBox())?.width).toBe(width);
  } finally {
    allowResponse.resolve();
  }
  await expect(button).toHaveAttribute("aria-label", /^OpenCode/);
  expect((await button.boundingBox())?.width).toBe(width);
  expect(await meterFrame.evaluate((frame, initial) => frame === initial, initialFrame)).toBe(true);
});
