import { folderProjectInput } from "../helpers/folder-project";
import { expect, test } from "../scripts/session-test";

test("the quota popover refreshes automatically and keeps its expanded list in a single viewport", async ({
  page,
  request,
}) => {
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
      status: "available",
      checkedAt: new Date(now).toISOString(),
      limits: [
        {
          id: "five_hour",
          label: "5-hour window",
          remainingPercent: 59,
          windowMinutes: 300,
          resetsAt: new Date(now + 93 * 60_000).toISOString(),
        },
      ],
    },
  ];
  await page.route("**/extensions/commands/pstdio.agent-quotas.command.quotas/execute", (route) =>
    route.fulfill({ json: { outcome: { ok: true, value: providers.toReversed() } } }),
  );

  await page.route("**/extensions/commands/pstdio.agent-quotas.command.status/execute", (route) =>
    route.fulfill({ json: { outcome: { ok: true, value: { selected: providers[0], options: providers } } } }),
  );

  await page.clock.install();
  await page.setViewportSize({ width: 1024, height: 640 });
  await page.goto(`/projects/${project.id}`);
  const trigger = page.locator("footer").getByRole("button", { name: "Agent quotas", exact: true });
  const popover = page.locator('[role="dialog"][aria-label="Agent quotas"]');
  const frame = popover.frameLocator("iframe");
  const codex = frame.getByRole("listitem", { name: "Codex" });
  const claude = frame.getByRole("listitem", { name: "Claude Code" });
  const reading = codex.getByRole("progressbar", { name: "5-hour window" });
  const codexChart = frame.getByLabel(/Codex 5-hour window quota history/);
  const claudeChart = frame.getByLabel(/Claude Code 5-hour window quota history/);
  await expect(popover).toBeHidden();
  await expect(frame.getByRole("progressbar", { name: "5-hour window", includeHidden: true })).toHaveAttribute(
    "aria-valuenow",
    "18",
  );
  await trigger.click();
  await expect(reading).toHaveAttribute("aria-valuenow", "18");
  await expect(frame.getByRole("button", { name: "Refresh quotas" })).toHaveCount(0);
  await expect(codex.getByText("At risk", { exact: true })).toBeVisible();
  await expect(claude).toHaveCount(0);

  const toggle = codex.getByRole("button", { name: "Quota charts for Codex" });
  const originalHeight = (await popover.boundingBox())!.height;
  await toggle.focus();
  await toggle.press("Enter");
  await expect.poll(async () => (await popover.boundingBox())!.height).toBeGreaterThan(originalHeight);
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(codexChart).toBeVisible();
  await expect(reading).toHaveCount(0);
  await expect(codexChart.getByText("18% left")).toBeVisible();
  await expect(codexChart.getByText(/^Resets in/)).toBeVisible();

  await frame.getByRole("button", { name: "Show all" }).click();
  await expect(frame.getByRole("listitem").first()).toHaveAccessibleName("Codex");
  await expect(claude.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "59");
  await page.setViewportSize({ width: 1024, height: 420 });
  await claude.getByRole("button", { name: "Quota charts for Claude Code" }).scrollIntoViewIfNeeded();
  const viewport = frame.locator('[data-scope="scroll-area"][data-part="viewport"]');
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect(
    await viewport.evaluate((element) => {
      const guest = element.ownerDocument.defaultView!;
      guest.scrollTo(0, 100);
      element.ownerDocument.body.scrollTop = 100;
      return Math.max(guest.scrollY, element.ownerDocument.body.scrollTop);
    }),
  ).toBe(0);
  await expect(frame.getByRole("button", { name: "Show current" })).toBeInViewport();
  await claude.getByRole("button", { name: "Quota charts for Claude Code" }).click();
  await expect(claudeChart).toBeVisible();
  await expect(codexChart).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(reading).toBeVisible();
  await frame.getByRole("button", { name: "Show current" }).click();
  await expect(claude).toHaveCount(0);
  await expect(reading).toBeVisible();

  await page.clock.fastForward(30_000);
  providers[0]!.limits[0]!.remainingPercent = 24;
  const selection = await request.post(
    `/v1/projects/${project.id}/extensions/commands/pstdio.agent-quotas.command.select/execute`,
    { data: { params: { provider: "harness-codex" } } },
  );
  expect(selection.ok()).toBe(true);
  await expect(reading).toHaveAttribute("aria-valuenow", "24");

  providers[0]!.limits[0]!.remainingPercent = 45;
  await page.clock.fastForward(30_000);
  await expect(reading).toHaveAttribute("aria-valuenow", "45");
  const meter = page.locator('footer iframe[title="Agent quotas"]').contentFrame();
  await expect(meter.getByText("5h 45%", { exact: true })).toBeVisible();

  await trigger.click();
  await expect(popover).toBeHidden();
  providers[0]!.limits[0]!.remainingPercent = 50;
  await trigger.click();
  await expect(reading).toHaveAttribute("aria-valuenow", "50");
});

test("switching sessions keeps the last quota reading until the widget can fit the new reading", async ({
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
  await expect(button.locator("svg:visible")).toHaveCount(0);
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
  await expect.poll(async () => (await button.boundingBox())!.width).toBeGreaterThan(width);
  expect(await meterFrame.evaluate((frame, initial) => frame === initial, initialFrame)).toBe(true);

  await page.locator("footer").getByRole("button", { name: "Agent quotas", exact: true }).click();
  const popover = page.getByRole("dialog", { name: "Agent quotas", exact: true }).frameLocator("iframe");
  await expect(popover.getByRole("listitem")).toHaveCount(1);
  await expect(popover.getByRole("listitem", { name: "OpenCode" })).toBeVisible();
});
