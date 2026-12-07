import { folderProjectInput } from "../helpers/folder-project";
import { homeFrame, homePage } from "../helpers/home-loading";
import { installPresentationTool } from "../helpers/presentation-tool";
import { type APIRequestContext, expect, type Page, test } from "../scripts/session-test";

const openDefaultPage = async (page: Page) => {
  await page.keyboard.press("Alt+Shift+K");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("textbox").fill(">Open default page");
  await palette.getByRole("option", { name: /Open default page/ }).click();
};

const emptyMain = (page: Page) => {
  const main = page.locator('[data-workbench-panel="main"]');
  return main
    .getByRole("group", { name: "Available tabs", exact: true })
    .or(main.getByText("No tabs available", { exact: true }));
};

test("Home shows project ideas and reopens recently used resources", async ({ page, request }) => {
  const harness = "pstdio.workbench-fixture.harness.fake";
  const response = await request.post("/v1/projects", {
    data: folderProjectInput({ name: "Home actions", agents: [harness] }),
  });
  expect(response.status()).toBe(201);
  const project = (await response.json()) as { id: string };
  const sessions: { id: string; title: string }[] = [];
  for (let i = 0; i < 7; i++) {
    const created = await request.post("/v1/sessions", {
      data: {
        project_id: project.id,
        title: `Home conversation ${i}`,
        prompt: "",
        agent: harness,
      },
    });
    expect(created.status()).toBe(201);
    sessions.push(await created.json());
  }
  await page.goto(`/projects/${project.id}`);
  await expect(homePage(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/extensions/pstdio.home/home$`));
  await expect(homeFrame(page).getByText("Recently Used", { exact: true })).toHaveCount(0);
  for (const mode of ["light", "dark"]) {
    await page.keyboard.press("Alt+Shift+K");
    const palette = page.getByRole("dialog", { name: "Command palette", exact: true });
    await palette.getByRole("textbox").fill(">Choose color theme");
    await palette.getByRole("option", { name: /Choose color theme/ }).click();
    await palette.getByRole("option", { name: mode === "dark" ? "Prompt Dark" : "Prompt Light", exact: true }).click();
    const screenshot = homeFrame(page).getByRole("img", { name: "Release checklist example interface", exact: true });
    await expect(screenshot).toHaveCount(1);
    await expect(screenshot).toHaveAttribute("src", new RegExp(`/release-checklist-${mode}\\.png$`));
    await screenshot.evaluate((image: HTMLImageElement) => image.decode());
  }
  await expect(homeFrame(page).getByRole("heading", { name: "Release checklist", exact: true })).toBeInViewport();
  await homeFrame(page)
    .getByRole("img", { name: "Release checklist example interface", exact: true })
    .evaluate((image: HTMLImageElement) => image.decode());
  const carousel = homeFrame(page).getByLabel("Home page ideas", { exact: true });
  const projectViewport = page.viewportSize()!;
  for (const width of [375, projectViewport.width]) {
    await page.setViewportSize({ width, height: projectViewport.height });
    const viewport = await carousel.locator('[data-slot="carousel-viewport"]').boundingBox();
    const nextIdea = await carousel.getByRole("button", { name: "Next idea" }).boundingBox();
    expect(nextIdea!.y).toBeGreaterThanOrEqual(viewport!.y + viewport!.height);
    expect(nextIdea!.x + nextIdea!.width).toBeLessThanOrEqual(width);
  }
  // The selected idea must start real work and open the resulting conversation.
  const building = page.waitForResponse(
    (response) =>
      response.url().includes("/extensions/commands/pstdio.home.command.build-home/execute") &&
      response.request().method() === "POST",
  );
  await homeFrame(page)
    .getByRole("article", { name: "Release checklist", exact: true })
    .getByRole("button", { name: "Build this!", exact: true })
    .click();
  const built = await building;
  expect(built.ok()).toBe(true);
  const result = (await built.json()) as { outcome: { ok: boolean; value: { sessionId: string } } };
  expect(result.outcome.ok).toBe(true);
  const created = await request.get(`/v1/sessions/${result.outcome.value.sessionId}`);
  expect(created.ok()).toBe(true);
  expect(await created.json()).toMatchObject({ project_id: project.id, title: "Build Home: Release checklist" });
  await expect(page.getByRole("tab", { name: "Build Home: Release checklist", exact: true })).toBeVisible();
  // Exploration must start a project-aware conversation rather than launch a preset build.
  await homeFrame(page).getByRole("tab", { name: "Show Something different", exact: true }).click();
  const different = homeFrame(page).getByRole("article", { name: "Something different", exact: true });
  await expect(different.getByRole("img", { name: "Question mark", exact: true })).toBeVisible();
  const exploring = page.waitForResponse(
    (response) =>
      response.url().includes("/extensions/commands/pstdio.home.command.build-home/execute") &&
      response.request().method() === "POST",
  );
  await different.getByRole("button", { name: "Get ideas", exact: true }).click();
  const explored = await (await exploring).json();
  expect(explored.outcome.ok, JSON.stringify(explored)).toBe(true);
  const exploration = await request.get(`/v1/sessions/${explored.outcome.value.sessionId}`);
  expect(await exploration.json()).toMatchObject({ project_id: project.id, title: "Explore Home ideas" });
  await expect(page.getByRole("tab", { name: "Explore Home ideas", exact: true })).toBeVisible();
  const conversationUrl = `/v1/sessions/${explored.outcome.value.sessionId}/conversation`;
  await expect
    .poll(async () => {
      const conversation = await (await request.get(conversationUrl)).json();
      return conversation.messages.some(
        (message: { role: string; parts: { type: string; text?: string }[] }) =>
          message.role === "user" && message.parts.some((part) => part.type === "text" && Boolean(part.text?.trim())),
      );
    })
    .toBe(true);
  await test.info().attach("home-exploration-conversation", {
    body: await (await request.get(conversationUrl)).body(),
    contentType: "application/json",
  });

  const session = sessions[6];
  await page.goto(
    `/projects/${project.id}/session?resource=${encodeURIComponent(`pstdio://extension-resource/session/${session.id}`)}`,
  );
  await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText(session.title);
  await page.getByRole("button", { name: "Back to project", exact: true }).click();
  await page.getByRole("option", { name: "Home", exact: true }).click();
  const recent = homeFrame(page).getByRole("button", { name: session.title, exact: true });
  await expect(recent).toBeVisible();
  await expect(recent.getByLabel(/Session status/)).toBeVisible();
  const ideas = await homeFrame(page).getByRole("region", { name: "Home page ideas", exact: true }).boundingBox();
  const recentBounds = await recent.boundingBox();
  expect(ideas).not.toBeNull();
  expect(recentBounds!.y + recentBounds!.height).toBeLessThan(ideas!.y);
  await recent.click();
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/session\\?`));
  await page.reload();
  await expect(page.getByRole("navigation", { name: "breadcrumb" })).toContainText(sessions[6].title);
  await page.getByRole("button", { name: "Back to project", exact: true }).click();
  await page.getByRole("option", { name: "Home", exact: true }).click();
  await expect(homeFrame(page).getByText("Recently Used", { exact: true })).toBeVisible();
});

test("Home keeps the selected idea visible when the dashboard resizes during paging", async ({ page, request }) => {
  const response = await request.post("/v1/projects", { data: folderProjectInput({ name: "Resize Home" }) });
  expect(response.ok()).toBe(true);
  const { id } = await response.json();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1280, height: 950 });
  await page.goto(`/projects/${id}`);
  const carousel = homeFrame(page).getByRole("region", { name: "Home page ideas" });
  const next = carousel.getByRole("button", { name: "Next idea" });
  for (const [width, title] of [
    [375, "Virtual office"],
    [1280, "Something different"],
    [375, "Release checklist"],
  ] as const) {
    await next.press("Enter");
    await page.setViewportSize({ width, height: 950 });
    await expect(carousel.getByRole("tab", { name: `Show ${title}` })).toHaveAttribute("aria-selected", "true");
    const slide = carousel.getByRole("article", { name: title });
    await expect
      .poll(() =>
        slide.evaluate((article) => {
          const viewport = article.closest('[data-slot="carousel-viewport"]')!;
          return Math.abs(article.getBoundingClientRect().left - viewport.getBoundingClientRect().left);
        }),
      )
      .toBeLessThan(3);
    await expect(next).toBeEnabled();
  }
  expect(errors).toEqual([]);
});

// Critical risk: a failed primary action must explain recovery without shifting the Home content.
test("Home anchors build failures to the selected idea and allows retry", async ({ page, request }) => {
  const created = await request.post("/v1/projects", {
    data: folderProjectInput({ name: "Home build recovery", agents: ["pstdio.workbench-fixture.harness.fake"] }),
  });
  expect(created.ok()).toBe(true);
  const project = (await created.json()) as { id: string };
  let attempts = 0;
  const failure = Promise.withResolvers<void>();
  await page.route("**/extensions/commands/pstdio.home.command.build-home/execute", async (route) => {
    attempts++;
    if (attempts === 1) {
      await failure.promise;
      // Let the host reject a real invalid command so its lifecycle settles before retry.
      const body = route.request().postDataJSON();
      await route.continue({
        postData: JSON.stringify({ ...body, params: { ...body.params, idea: null } }),
      });
      return;
    }
    await route.continue();
  });
  try {
    await page.goto(`/projects/${project.id}`);
    const home = homeFrame(page);
    await expect(homePage(page)).toBeVisible();
    const build = home
      .getByRole("article", { name: "Release checklist", exact: true })
      .getByRole("button", { name: "Build this!", exact: true });
    const rejected = page.waitForResponse(
      (response) =>
        response.url().includes("/extensions/commands/pstdio.home.command.build-home/execute") &&
        response.request().method() === "POST",
    );
    await build.click();
    await home.getByRole("button", { name: "Next idea", exact: true }).click();
    await expect(home.getByRole("heading", { name: "Virtual office", exact: true })).toBeInViewport();
    failure.resolve();
    const rejection = await (await rejected).json();
    expect(rejection.outcome).toMatchObject({ ok: false, status: "rejected" });
    const error = home.getByRole("dialog", { name: "Could not start building", exact: true });
    await expect(error).toBeVisible();
    await expect(home.getByRole("heading", { name: "Release checklist", exact: true })).toBeInViewport();
    await expect(error.getByRole("alert")).toContainText(rejection.outcome.reason);
    await page.keyboard.press("Escape");
    await expect(error).toBeHidden();
    await expect(build).toBeFocused();
    const retry = page.waitForResponse(
      (response) =>
        response.url().includes("/extensions/commands/pstdio.home.command.build-home/execute") &&
        response.request().method() === "POST",
    );
    await build.press("Enter");
    const retried = await (await retry).json();
    expect(retried.outcome.ok, JSON.stringify(retried)).toBe(true);
    await expect(page.getByRole("tab", { name: "Build Home: Release checklist", exact: true })).toBeVisible();
    expect(attempts).toBe(2);
  } finally {
    failure.resolve();
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

test("disabling Home exposes the existing empty panel and enabling it restores one page", async ({ page, request }) => {
  const created = await request.post("/v1/projects", { data: folderProjectInput({ name: "Home lifecycle" }) });
  expect(created.status()).toBe(201);
  const project = (await created.json()) as { id: string };
  await page.goto(`/projects/${project.id}`);
  await expect(homePage(page)).toBeVisible();
  const listed = (await (await request.get(`/v1/projects/${project.id}/extensions`)).json()) as {
    extensions: { id: string; extensionId: string }[];
  };
  const instance = listed.extensions.find((entry) => entry.extensionId === "pstdio.home")!;
  expect(instance).toBeTruthy();
  const enable = (enabled: boolean) =>
    request.patch(`/v1/projects/${project.id}/extensions/${instance.id}`, { data: { enabled } });
  expect((await enable(false)).ok()).toBe(true);
  await expect(page.getByRole("option", { name: "Home", exact: true })).toHaveCount(0);
  await expect(emptyMain(page)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("option", { name: "Sessions", exact: true })).toBeVisible();
  await expect(page.getByRole("option", { name: "Home", exact: true })).toHaveCount(0);
  await expect(emptyMain(page)).toBeVisible();
  await page.getByRole("option", { name: "Search", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  const reenabled = page.waitForEvent("console", {
    predicate: (message) =>
      message.text().includes('"event":"registration-ready"') && message.text().includes(project.id),
  });
  expect((await enable(true)).ok()).toBe(true);
  await reenabled;
  await page.getByRole("option", { name: "Home", exact: true }).click();
  await expect(homePage(page)).toBeVisible();
  await expect(page.locator('iframe[title="Home"]')).toHaveCount(1);
  await page.getByRole("option", { name: "Sessions", exact: true }).click();
  await page.keyboard.press("Alt+Shift+Space");
  await page.keyboard.press("g");
  await page.keyboard.press("h");
  await expect(homePage(page)).toBeVisible();
});

test("uninstalled Home leaves the project root on the existing empty panel", async ({ page, request }) => {
  const created = await request.post("/v1/projects", { data: folderProjectInput({ name: "Home unavailable" }) });
  expect(created.status()).toBe(201);
  const project = (await created.json()) as { id: string };
  const listed = (await (await request.get(`/v1/projects/${project.id}/extensions`)).json()) as {
    extensions: { id: string; extensionId: string }[];
  };
  const instance = listed.extensions.find((entry) => entry.extensionId === "pstdio.home")!;
  expect(instance).toBeTruthy();
  expect((await request.delete(`/v1/projects/${project.id}/extensions/${instance.id}?deleteUserData=true`)).ok()).toBe(
    true,
  );
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByRole("option", { name: "Sessions", exact: true })).toBeVisible();
  await expect(emptyMain(page)).toBeVisible();
  await expect(page.locator('iframe[title="Home"]')).toHaveCount(0);
  await page.getByRole("option", { name: "Sessions", exact: true }).click();
  await page.getByRole("button", { name: "Back to project", exact: true }).click();
  await expect(emptyMain(page)).toBeVisible();
  await expect(page.getByRole("option", { name: "Notes", exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}$`));
  await page.goto(`/projects/${project.id}/extensions/pstdio.pstdio-workspaces/workspaces`);
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/extensions/pstdio.workspaces/workspaces$`));
  await expect(
    page.locator('[data-workbench-region="main"] [data-workbench-view="pstdio.workspaces.view.workspaces"]'),
  ).toBeVisible();
  await page.getByRole("option", { name: "Sessions", exact: true }).click();
  await page.getByRole("button", { name: "Back to project", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${project.id}/extensions/pstdio.workspaces/workspaces$`));
});

test("Home keeps setup recovery feedback beside the action", async ({ page, request }) => {
  const created = await request.post("/v1/projects", { data: folderProjectInput({ name: "Home recovery" }) });
  expect(created.status()).toBe(201);
  const project = (await created.json()) as { id: string };
  let setupBlocked = true;
  let retries = 0;
  // Inject supported service failures at their public HTTP boundary; retry still runs the real setup service.
  await page.route("**/extensions/commands/pstdio.home.command.read/execute", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    if (setupBlocked && body.outcome?.ok) body.outcome.value.setupError = "Setup needs recovery";
    await route.fulfill({ response, json: body });
  });
  await page.route(`**/v1/projects/${project.id}/retry-setup`, async (route) => {
    retries++;
    if (retries === 1) return route.fulfill({ status: 503, json: { error: "Setup temporarily unavailable" } });
    setupBlocked = false;
    await route.continue();
  });
  try {
    await page.goto(`/projects/${project.id}`);
    const home = homeFrame(page);
    await expect(home.getByText("Setup needs recovery", { exact: true })).toBeVisible();
    await home.getByRole("button", { name: "Retry setup", exact: true }).click();
    await expect(home.getByText(/Setup temporarily unavailable/)).toBeVisible();
    await home.getByRole("button", { name: "Retry setup", exact: true }).click();
    await expect(home.getByRole("button", { name: "Retry setup", exact: true })).toHaveCount(0);
    expect(retries).toBe(2);
  } finally {
    // Assertions are complete; late read injections may finish after interception is removed.
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

const presentationProject = async (page: Page, request: APIRequestContext) => {
  const created = await request.post("/v1/projects", { data: folderProjectInput({ name: "Replaceable tools" }) });
  expect(created.ok()).toBe(true);
  const project = (await created.json()) as { id: string };
  const cleanup = await installPresentationTool(request, project.id);
  const workspacesUrl = `/v1/workspaces?project_id=${project.id}`;
  const before = (await (await request.get(workspacesUrl)).json()) as { id: string; isDefault: boolean }[];
  const sessionResponse = await request.post("/v1/sessions", {
    data: {
      project_id: project.id,
      title: "Retained conversation",
      prompt: "Keep running __fake_hold__",
      agent: "pstdio.workbench-fixture.harness.fake",
    },
  });
  expect(sessionResponse.ok()).toBe(true);
  const session = await sessionResponse.json();
  await expect
    .poll(async () => (await (await request.get(`/v1/sessions/${session.id}`)).json()).status)
    .toBe("in_progress");
  await page.goto(`/projects/${project.id}`);
  await expect(homePage(page)).toBeVisible();
  const registrationReady = () =>
    page.waitForEvent("console", {
      predicate: (message) =>
        message.text().includes('"event":"registration-ready"') && message.text().includes(project.id),
    });
  const toggle = async (names: string[]) => {
    await page.getByRole("option", { name: "Extensions", exact: true }).click();
    for (const name of names) {
      const row = page.getByTestId("extension-entry").filter({ hasText: name });
      const changed = page.waitForResponse(
        (response) =>
          response.url().includes(`/v1/projects/${project.id}/extensions/`) && response.request().method() === "PATCH",
      );
      const registered = registrationReady();
      await row.getByRole("switch", { name: `Toggle ${name}`, exact: true }).click();
      expect((await changed).ok()).toBe(true);
      await registered;
    }
  };
  return {
    project,
    before,
    toggle,
    chooseDefault: async (alternative: boolean) => {
      // HTTP persistence completes before the dashboard applies the new composition.
      const registered = registrationReady();
      const response = await request.put(`/v1/projects/${project.id}/composition`, {
        data: {
          defaultPage: alternative
            ? { kind: "page", extensionId: "test.presentation-tool", id: "welcome" }
            : { kind: "page", extensionId: "pstdio.home", id: "home" },
          resourceOpeners: [
            {
              resourceKind: { kind: "resource-kind", extensionId: "pstdio", id: "workspace" },
              opener: { kind: "command", extensionId: "test.presentation-tool", id: "inspect-record" },
            },
          ],
        },
      });
      expect(response.ok(), await response.text()).toBe(true);
      await registered;
    },
    assertRetained: async () => {
      expect(await (await request.get(workspacesUrl)).json()).toEqual(before);
      expect((await (await request.get(`/v1/sessions/${session.id}`)).json()).status).toBe("in_progress");
    },
    dispose: async () => {
      try {
        await request.delete(`/v1/projects/${project.id}`);
      } finally {
        cleanup();
      }
    },
  };
};
const bundledPresentation = ["Home", "Workspaces", "Prompt Studio Cloud"];

// Critical risk: explicit project choices must work with independently installed pages and arbitrary paths.
test("configured ordinary tools open the default and workspace resources without reserved page roles", async ({
  page,
  request,
}) => {
  const fixture = await presentationProject(page, request);
  const { project } = fixture;
  try {
    const refreshed = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/v1/projects/${project.id}/extensions/ui`) && response.request().method() === "GET",
    );
    await fixture.chooseDefault(true);
    await refreshed;
    await expect(homePage(page)).toBeVisible();
    await openDefaultPage(page);
    await fixture.toggle(bundledPresentation);
    const alternative = page
      .getByRole("region", { name: "Main", exact: true })
      .frameLocator('iframe[title="Alternative presentation"]');
    await openDefaultPage(page);
    await expect(alternative.getByRole("heading", { name: "Alternative welcome" })).toBeVisible();
    await page.reload();
    await expect(alternative.getByRole("heading", { name: "Alternative welcome" })).toBeVisible();
    await page.goto(`/projects/${project.id}/extensions/test.presentation-tool/collection`);
    await expect(alternative.getByRole("heading", { name: "Alternative catalog" })).toBeVisible();
    const workspace = fixture.before.find((item) => item.isDefault)!;
    const response = await request.post(`/v1/projects/${project.id}/resource-openings`, {
      data: {
        resources: [{ type: "workspace", extensionId: "pstdio", projectId: project.id, id: workspace.id }],
      },
    });
    expect(response.ok(), await response.text()).toBe(true);
    const [opening] = await response.json();
    expect(opening.target.page).toEqual({ kind: "page", extensionId: "test.presentation-tool", id: "inspect" });
    const resource = encodeURIComponent(`pstdio://extension-resource/workspace/${workspace.id}?extensionId=pstdio`);
    await page.goto(`/projects/${project.id}/extensions/test.presentation-tool/reading-room?resource=${resource}`);
    await expect(alternative.getByRole("heading", { name: "Alternative inspect" })).toBeVisible();
    const cloud = page
      .getByRole("group", { name: "Alternative presentation", exact: true })
      .frameLocator('iframe[title="Alternative presentation"]');
    await expect(cloud.getByText("Cloud signed out", { exact: true })).toBeVisible();
    expect((await request.get("/v1/account")).ok()).toBe(true);
    expect((await request.get(`/v1/account/projects/${project.id}/sync`)).ok()).toBe(true);
    await fixture.assertRetained();
  } finally {
    await fixture.dispose();
  }
});

// Critical risk: absence must retain recovery controls, shared records, and a live session.
test("disabled presentation preserves host work and recovers through extension controls", async ({ page, request }) => {
  const fixture = await presentationProject(page, request);
  try {
    await fixture.chooseDefault(true);
    await fixture.toggle(bundledPresentation);
    await fixture.toggle(["Alternative presentation"]);
    await openDefaultPage(page);
    await expect(emptyMain(page)).toBeVisible();
    await expect(page.getByRole("option", { name: "Notes", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: "Sessions", exact: true })).toBeVisible();
    await fixture.assertRetained();
    await fixture.toggle(bundledPresentation);
    await openDefaultPage(page);
    await expect(emptyMain(page)).toBeVisible();
    await fixture.chooseDefault(false);
    await openDefaultPage(page);
    await expect(homePage(page)).toBeVisible();
    await expect(page.locator('iframe[title="Home"]')).toHaveCount(1);
    await fixture.assertRetained();
  } finally {
    await fixture.dispose();
  }
});
