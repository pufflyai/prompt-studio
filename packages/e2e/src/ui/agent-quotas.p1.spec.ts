import { folderProjectInput } from "../helpers/folder-project";
import { expect, test } from "../scripts/session-test";

const quotaReports = (now: number) => [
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
        resetsAt: new Date(now + 66 * 60_000).toISOString(),
      },
      {
        id: "code_review",
        label: "Code review · 1-hour window",
        remainingPercent: 75,
        windowMinutes: 60,
        resetsAt: new Date(now + 30 * 60_000).toISOString(),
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
        remainingPercent: 26,
        windowMinutes: 300,
        resetsAt: new Date(now + 240 * 60_000).toISOString(),
      },
      {
        id: "model_scoped_1",
        label: "Model one",
        remainingPercent: 13,
        windowMinutes: 300,
        resetsAt: new Date(now + 240 * 60_000).toISOString(),
      },
      {
        id: "model_scoped_2",
        label: "Model two",
        remainingPercent: 91,
        windowMinutes: 300,
        resetsAt: new Date(now + 270 * 60_000).toISOString(),
      },
      {
        id: "model_scoped_3",
        label: "Model three",
        remainingPercent: 8,
        windowMinutes: 300,
        resetsAt: new Date(now + 270 * 60_000).toISOString(),
      },
    ],
  },
];

test("all harness readings stay reachable in one scrolling viewport through view changes and refresh", async ({
  page,
  request,
}) => {
  const response = await request.post("/v1/projects", { data: folderProjectInput({ name: "Agent quotas" }) });
  expect(response.ok()).toBe(true);
  const project = await response.json();
  const providers = quotaReports(Date.now());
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
  await expect(frame.getByRole("progressbar", { includeHidden: true })).toHaveCount(6);
  await trigger.click();
  await expect(reading).toHaveAttribute("aria-valuenow", "18");
  await expect(frame.getByRole("button", { name: "Refresh quotas" })).toHaveCount(0);
  await expect(frame.getByText("At risk", { exact: true })).toHaveCount(0);
  await expect(codex.getByText("On track for 105% usage")).toBeVisible();
  await expect(claude.getByText("On track for 370% usage")).toBeVisible();
  await expect(frame.getByText(/On track for/)).toHaveCount(4);
  await expect(reading).toHaveAttribute("aria-valuetext", /105% projected use/);
  const reviewLimit = codex.getByRole("progressbar", { name: "Code review · 1-hour window" });
  await expect(reviewLimit).toHaveAttribute("aria-valuetext", /50% projected use/);
  await expect(frame.getByRole("listitem").first()).toHaveAccessibleName("Codex");
  const otherReading = claude.getByRole("progressbar", { name: "5-hour window" });
  await expect(otherReading).toHaveAttribute("aria-valuenow", "26");
  const expand = frame.getByRole("button", { name: "Show quota dashboard" });
  const collapse = frame.getByRole("button", { name: "Show compact quotas" });
  await expect(expand).toHaveAttribute("aria-pressed", "false");
  await expect(expand).toHaveText("");
  await expect(frame.getByRole("list").getByRole("button")).toHaveCount(0);
  await codex.getByText("Codex", { exact: true }).click();
  await expect(reading).toBeVisible();
  await expect(reviewLimit).toBeVisible();

  const width = () => popover.evaluate((element) => element.clientWidth);
  const compactWidth = await width();
  await expand.press("Enter");
  await expect(collapse).toHaveAttribute("aria-pressed", "true");
  await expect(codexChart).toBeVisible();
  await expect(claudeChart).toBeVisible();
  await expect.poll(width).toBeGreaterThan(compactWidth);
  const separateRows = () =>
    frame.getByRole("listitem").evaluateAll(([first, second]) => {
      const a = first!.getBoundingClientRect();
      const b = second!.getBoundingClientRect();
      return a.left === b.left && a.bottom <= b.top;
    });
  await expect.poll(separateRows).toBe(true);
  await expect(codexChart.locator("circle")).toHaveCount(3);
  await expect(claudeChart.locator("circle")).toHaveCount(3);
  await expect(codexChart.locator("[stroke-dasharray]")).toHaveCount(1);
  await expect(codexChart.getByText("105% projected use")).toBeVisible();
  await expect(codex.getByText(/^Limit at/)).toBeVisible();
  await expect(frame.getByText("Forecast", { exact: true })).toHaveCount(0);
  const steep = claude.getByLabel(/Model one quota history/);
  await expect
    .poll(async () => {
      const marker = await steep.locator("circle[stroke]").boundingBox();
      const remaining = await steep.getByText("13% left").boundingBox();
      return !!marker && !!remaining && remaining.x + remaining.width <= marker.x;
    })
    .toBe(true);
  await page.setViewportSize({ width: 320, height: 640 });
  await expect.poll(separateRows).toBe(true);
  await expect(codexChart.getByText("18% left")).toBeVisible();
  await expect(codex.getByText(/^Resets in/).first()).toBeVisible();
  await expect(codex.getByLabel(/quota history/)).toHaveCount(2);
  await expect(claude.getByLabel(/quota history/)).toHaveCount(4);
  const reviewChart = codex.getByLabel(/Code review · 1-hour window quota history/);
  await expect(reviewChart.locator("circle")).toHaveCount(2);
  const title = codex.getByText("Code review · 1-hour window", { exact: true });
  const projection = reviewChart.getByText("50% projected use", { exact: true });
  await expect(title).toBeVisible();
  await expect(projection).toBeVisible();
  await expect
    .poll(async () => {
      const name = await title.boundingBox();
      const forecast = await projection.boundingBox();
      return !!name && !!forecast && (name.y + name.height <= forecast.y || name.x + name.width <= forecast.x);
    })
    .toBe(true);
  for (const [chart, balance] of [
    [claude.getByLabel(/Model two quota history/), "91% left"],
    [claude.getByLabel(/Model three quota history/), "8% left"],
  ] as const) {
    await expect
      .poll(async () => {
        const label = await chart.getByText(balance, { exact: true }).boundingBox();
        const point = await chart.locator("circle:not([stroke])").first().boundingBox();
        return !!label && !!point && label.x > point.x && label.y >= point.y;
      })
      .toBe(true);
  }
  await claudeChart.scrollIntoViewIfNeeded();
  const balance = claudeChart.getByText("26% left");
  const crossing = claudeChart.locator("circle[stroke]");
  await expect(balance).toBeVisible();
  await expect(crossing).toBeVisible();
  await expect
    .poll(async () => {
      const label = await balance.boundingBox();
      const ring = await crossing.boundingBox();
      return !!label && !!ring && label.y >= ring.y + ring.height;
    })
    .toBe(true);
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
  await expect(collapse).toBeInViewport();
  await page.setViewportSize({ width: 1024, height: 640 });
  await expect.poll(width).toBeGreaterThan(compactWidth);
  await collapse.click();
  await expect(expand).toHaveAttribute("aria-pressed", "false");
  await expect.poll(width).toBe(compactWidth);
  await claude.getByText("Claude Code", { exact: true }).click();
  await expect(otherReading).toBeVisible();
  await expect(frame.getByRole("progressbar")).toHaveCount(6);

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

  await expand.click();
  await expect(collapse).toBeVisible();
  await trigger.click();
  await expect(popover).toBeHidden();
  providers[0]!.limits[0]!.remainingPercent = 50;
  await trigger.click();
  await expect(reading).toHaveAttribute("aria-valuenow", "50");
  await expect(otherReading).toBeVisible();
  await expect.poll(width).toBe(compactWidth);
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

  await page.route("**/extensions/commands/pstdio.agent-quotas.command.quotas/execute", (route) =>
    route.fulfill({
      json: {
        outcome: {
          ok: true,
          value: [
            { id: "harness-claude-code", label: "Claude Code", status: "unavailable", limits: [] },
            {
              id: "harness-open-code",
              label: "OpenCode",
              status: "available",
              checkedAt: new Date().toISOString(),
              limits: [{ id: "five_hour", label: "5-hour window", remainingPercent: 4 }],
            },
          ],
        },
      },
    }),
  );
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
  await expect(popover.getByRole("listitem").first()).toHaveAccessibleName("OpenCode");
  await expect(popover.getByRole("listitem", { name: "Claude Code" })).toBeVisible();
});

test("the dashboard is available only while at least one harness has a reading", async ({ page, request }) => {
  const response = await request.post("/v1/projects", { data: folderProjectInput({ name: "Empty quotas" }) });
  expect(response.ok()).toBe(true);
  const { id } = await response.json();
  const providers = quotaReports(Date.now());
  const empty = providers.map((provider) => ({
    ...provider,
    status: "unavailable",
    limits: [],
    message: `${provider.label} unavailable`,
  }));
  const saved = {
    ...providers[0]!,
    status: "unavailable",
    lastSuccessfulAt: providers[0]!.checkedAt,
    message: "Quota check timed out.",
  };
  let readings: ((typeof empty)[number] | (typeof providers)[number] | typeof saved)[] = empty;
  await page.route("**/extensions/commands/pstdio.agent-quotas.command.quotas/execute", (route) =>
    route.fulfill({ json: { outcome: { ok: true, value: readings } } }),
  );
  await page.clock.install();
  await page.goto(`/projects/${id}`);
  const popover = page.locator('[role="dialog"][aria-label="Agent quotas"]');
  const frame = popover.frameLocator("iframe");
  await page.locator("footer").getByRole("button", { name: "Agent quotas", exact: true }).click();
  const message = frame.getByText("No quota data available.", { exact: true });
  await expect(message).toHaveCount(2);
  await expect(frame.getByRole("button")).toHaveCount(0);
  const width = () => popover.evaluate((element) => element.clientWidth);
  const compactWidth = await width();

  readings = [providers[0]!, empty[1]!];
  await page.clock.fastForward(60_000);
  await frame.getByRole("button", { name: "Show quota dashboard" }).click();
  await expect.poll(width).toBeGreaterThan(compactWidth);
  await expect(message).toHaveCount(1);
  await frame.getByText("Codex", { exact: true }).click();
  await expect(frame.getByLabel(/quota history/)).toHaveCount(2);

  readings = [saved, empty[1]!];
  await page.clock.fastForward(2 * 60 * 60_000);
  await expect(frame.locator("time")).toHaveAttribute("datetime", saved.lastSuccessfulAt);
  await expect(frame.getByText(saved.message)).toBeVisible();
  await expect(frame.getByText("Previous window", { exact: true })).toHaveCount(2);
  await expect(frame.getByLabel(/quota history/)).toHaveCount(2);
  await expect(frame.getByRole("button", { name: "Show compact quotas" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(width).toBeGreaterThan(compactWidth);

  readings = [providers[0]!, empty[1]!];
  await page.clock.fastForward(60_000);
  await expect(frame.locator("time")).toHaveCount(0);
  await expect(frame.getByLabel(/quota history/)).toHaveCount(2);

  // Only the harness without saved data is still enabled.
  readings = [empty[1]!];
  await page.clock.fastForward(60_000);
  await expect(message).toHaveCount(1);
  await expect(frame.getByRole("button")).toHaveCount(0);
  await expect.poll(width).toBe(compactWidth);

  readings = [];
  await page.clock.fastForward(60_000);
  await expect(frame.getByText("No enabled harnesses report quotas")).toBeVisible();
  await expect(message).toHaveCount(1);
  await expect(frame.getByRole("button")).toHaveCount(0);
});
