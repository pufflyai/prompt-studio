import { strict as assert } from "node:assert";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { conversationFixture } from "pst-benchmarks/writer";
import { desktopProject } from "../../ui/helpers/desktop-project";
import { memoryRequest, type readMemoryRuntime } from "../desktop-memory-app";

type Runtime = NonNullable<ReturnType<typeof readMemoryRuntime>>;
export const request = memoryRequest;
export const wait = async (predicate: () => Promise<boolean>, description: string, signal: AbortSignal) => {
  const started = performance.now();
  while (!(await predicate())) {
    signal.throwIfAborted();
    if (performance.now() - started >= 30_000) throw new Error(`Timed out waiting for ${description}`);
    await Bun.sleep(100);
  }
};
export const workbench = async (
  browser: { contexts: () => { pages: () => Page[] }[] },
  runtime: Runtime,
  signal: AbortSignal,
) => {
  let page: Page | undefined;
  await wait(
    async () => {
      page = browser
        .contexts()[0]
        ?.pages()
        .find((candidate) => candidate.url().startsWith(runtime.origin));
      return Boolean(page);
    },
    "workbench page",
    signal,
  );
  await page!.addInitScript(() => {
    if (window === window.top) localStorage.setItem("onboarding-complete", "true");
  });
  // A stalled renderer may never answer another evaluation after a mount timeout.
  const renderer = { crashed: false, pageErrors: 0, loaded: false };
  const crash = () => {
    renderer.crashed = true;
  };
  const pageError = () => {
    renderer.pageErrors++;
  };
  const load = () => {
    renderer.loaded = true;
  };
  page!.on("crash", crash).on("pageerror", pageError).on("load", load);
  try {
    await expect(page!.locator("#root")).not.toBeEmpty();
  } catch (error) {
    console.error("Workbench events during mount", renderer);
    throw error;
  } finally {
    page!.off("crash", crash).off("pageerror", pageError).off("load", load);
  }
  return page!;
};

/** B2/B3/B4/B5/B8 use the same checked conversation, file and idle terminal fixture. */
export const seedProject = async (
  runtime: Runtime,
  page: Page,
  home: string,
  signal: AbortSignal,
  name = "Critical workload",
) => {
  const projectPath = join(home, name.replaceAll(" ", "-").toLowerCase());
  mkdirSync(projectPath, { recursive: true });
  writeFileSync(join(projectPath, conversationFixture.file.name), conversationFixture.file.content);
  const project = await request(runtime, "/projects", {
    name,
    initial_workspace: { provider_id: "pstdio.root", params: { path: projectPath } },
  });
  assert.equal(
    project.extension_warnings?.length ?? 0,
    0,
    `Default tool setup failed: ${JSON.stringify(project.extension_warnings)}`,
  );
  const session = await request(runtime, "/sessions", {
    project_id: project.id,
    title: `${name} conversation`,
    agent: "pstdio.workbench-fixture.harness.fake",
  });
  for (let index = 0; index < conversationFixture.turns; index++) {
    await request(runtime, `/sessions/${session.id}/follow-up`, {
      prompt: `Message ${index + 1}: ${conversationFixture.prompt}`,
    });
    await wait(
      async () => (await request(runtime, `/sessions/${session.id}`)).status === "completed",
      "completed conversation turn",
      signal,
    );
  }
  const conversation = await request(runtime, `/sessions/${session.id}/conversation`);
  assert.equal(conversation.messages.length, conversationFixture.messages);
  await selectProject(page, project.name);
  await desktopProject(page, project.name).click();
  await openConversation(page, session.title);
  // Project mode provides Main and Side. The terminal is addable in Side.
  await showSidePanel(page);
  const add = page
    .locator('[data-workbench-panel-header="side"]')
    .getByRole("button", { name: "Add panel", exact: true });
  const menu = await add.getAttribute("aria-haspopup");
  await add.click();
  if (menu === "menu") await page.getByRole("menuitem", { name: "Open terminal", exact: true }).click();
  const terminal = page.getByRole("textbox", { name: "Terminal input" });
  await terminal.fill(conversationFixture.terminal);
  await terminal.press("Enter");
  await expect(page.locator(".xterm:visible .xterm-rows")).toContainText("__memory_idle__");
  await desktopProject(page, project.name).click();
  await page.getByRole("option", { name: "Workspaces", exact: true }).click();
  const workspace = (await request(runtime, `/projects/${project.id}/workspaces`)).items[0];
  await page
    .getByRole("region", { name: "Main", exact: true })
    .getByRole("option")
    .filter({ hasText: workspace.workspace_shorthand })
    .click();
  await page
    .getByRole("region", { name: "Files", exact: true })
    .getByRole("option", { name: conversationFixture.file.name, exact: true })
    .click();
  await page.locator(".monaco-editor:visible").waitFor();
  return { project, session, workspace, expectedMessages: conversation.messages };
};
export type ProjectFixture = Awaited<ReturnType<typeof seedProject>>;
// Desktop owns one workbench per project. Browser URL navigation does not select
// or navigate an inactive desktop workbench; use the same controls as the user.
export const selectProject = async (page: Page, name: string) => {
  const project = desktopProject(page, name);
  if (!(await project.isVisible())) {
    const picker = page.getByRole("dialog").filter({
      has: page.getByRole("button", { name: "Create project", exact: true }),
    });
    if (!(await picker.isVisible())) await page.getByRole("button", { name: "Switch project", exact: true }).click();
    await picker.getByText(name, { exact: true }).click();
  }
  // First opening a prepared project's workbench can outlast the default assertion allowance.
  // Measured switches still record their complete elapsed time against the fixed product budget.
  await expect(project).toBeVisible({ timeout: 30_000 });
};
// A background stream adds “New activity” to the option’s accessible name.
const openConversation = async (page: Page, title: string) => {
  const options = page.locator('[data-workbench-region="sidenav"]').getByRole("option");
  const row = (label: string) => options.filter({ has: page.getByText(label, { exact: true }) });
  await row("Sessions").click();
  await row(title).click();
  const composer = page.locator('[data-testid="content-editable"][contenteditable="true"]:visible');
  await composer.waitFor();
  return composer;
};

const showSidePanel = async (page: Page) => {
  const show = page.getByRole("button", { name: "Show Side Panel", exact: true });
  if (await show.isVisible()) await show.click();
};

export const projectActions = (runtime: Runtime, page: Page, fixture: ProjectFixture) => ({
  async home() {
    await selectProject(page, fixture.project.name);
    // Selecting the already active project leaves its open Sidenav level.
    await desktopProject(page, fixture.project.name).click();
  },
  async conversation() {
    await this.home();
    return openConversation(page, fixture.session.title);
  },
  async file() {
    await this.home();
    await page.getByRole("option", { name: "Workspaces", exact: true }).click();
    await page
      .getByRole("region", { name: "Main", exact: true })
      .getByRole("option")
      .filter({ hasText: fixture.workspace.workspace_shorthand })
      .click();
    await page
      .getByRole("region", { name: "Files", exact: true })
      .getByRole("option", { name: conversationFixture.file.name, exact: true })
      .click();
    await expect(page.locator(".monaco-editor:visible .view-lines")).toContainText("memoryWorkload");
  },
  async terminal() {
    await showSidePanel(page);
    await expect(page.getByRole("textbox", { name: "Terminal input" })).toBeVisible();
  },
  async verify() {
    // Restoration must select the saved project itself, before any corrective click.
    await expect(desktopProject(page, fixture.project.name)).toBeVisible();
    const conversation = await request(runtime, `/sessions/${fixture.session.id}/conversation`);
    assert.deepEqual(conversation.messages, fixture.expectedMessages, "Saved conversation changed");
    await this.conversation();
    const last = fixture.expectedMessages.at(-1).parts.find((part: { type: string }) => part.type === "text");
    assert(last?.text, "Saved response text missing");
    await expect(page.getByRole("log")).toContainText(last.text);
    await this.file();
    await this.terminal();
    const terminal = page.getByRole("textbox", { name: "Terminal input" });
    await terminal.fill("echo __critical_restored__");
    await terminal.press("Enter");
    await expect(
      page.locator(".xterm:visible .xterm-rows > div").filter({ hasText: /^__critical_restored__\s*$/ }),
    ).toBeVisible();
  },
});
