import { type ChildProcess, spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { expect, test as playwrightTest } from "@playwright/test";
import { folderProjectInput } from "../helpers/folder-project";
import { stopChildProcess } from "../scripts/child-process";

const repoRoot = resolve(import.meta.dirname, "../../../..");

type CanvasProject = { root: string; projectId?: string };

const test = playwrightTest.extend<{ canvasProject: CanvasProject }>({
  canvasProject: async ({ request, baseURL }, use) => {
    const parent = process.env.E2E_FIXTURE_ROOT ?? process.env.E2E_HOME ?? tmpdir();
    mkdirSync(parent, { recursive: true });
    const fixture: CanvasProject = { root: mkdtempSync(join(parent, "canvas-project-")) };
    try {
      await use(fixture);
    } finally {
      // The launcher removes its run directory after host shutdown if unlinking fails here.
      if (fixture.projectId) {
        const deleted = await request.delete(`${baseURL}/v1/projects/${fixture.projectId}`);
        expect(deleted.ok(), `Project cleanup returned ${deleted.status()} ${await deleted.text()}`).toBe(true);
      }
      rmSync(fixture.root, { recursive: true, force: true });
    }
  },
});

const writeProject = (root: string, label: string, color = "rgb(0, 128, 0)") => {
  const files: Record<string, string> = {
    "package.json": `{ "name": "canvas-project", "private": true }\n`,
    "src/button.css": `@font-face { font-family: CanvasFixture; src: url(./fixture.woff2); } .button { color: ${color}; font-family: CanvasFixture; }\n`,
    "src/button.tsx": `import "./button.css";\nexport const Button = (props: { label: string }) => <button className="button">${label}: {props.label}</button>;\n`,
    "src/default.json": '{"name":"Default","values":{"label":"Save"}}',
    "src/button.canvas.tsx": `import { Button } from "./button";
import config from "./default.json";
export default { title: "Components/Button", component: Button, args: config.values,
 controls: { label: { type: "select", label: "Label", options: [{ value: "Save", label: "Save" }, { value: "Archive", label: "Archive" }] } },
 save: { file: "default.json", key: "values" } };
export const Primary = {};
`,
  };
  mkdirSync(join(root, "src"), { recursive: true });
  copyFileSync(
    join(repoRoot, "packages/ui/node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2"),
    join(root, "src/fixture.woff2"),
  );
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
};

// Critical: seeing a project's own components is UI Canvas's primary task. A project that runs
// `pstdio-canvas watch` must see its canvas, and edits, including style-only ones, must reach the
// open frame.
test("UI Canvas shows a project's own canvas and follows edits to its component and styles", async ({
  page,
  request,
  baseURL,
  canvasProject,
}) => {
  const { root } = canvasProject;
  let watcher: ChildProcess | undefined;
  try {
    writeProject(root, "Version 1");
    mkdirSync(join(root, "node_modules"));
    for (const name of ["react", "react-dom"])
      symlinkSync(join(import.meta.dirname, "../../node_modules", name), join(root, "node_modules", name), "dir");

    const created = await request.post(`${baseURL}/v1/projects`, {
      data: folderProjectInput({ name: "Canvas project" }, root),
    });
    expect(created.ok(), await created.text()).toBe(true);
    const project = (await created.json()) as { id: string };
    canvasProject.projectId = project.id;
    // Opened before any build exists, the list must fill in once the watcher writes one.
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.goto(`/projects/${project.id}/extensions/pstdio.canvas/canvases`);
    await expect(page.getByText("UI Canvas", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Components", { exact: true })).toHaveCount(0);
    watcher = spawn("bun", [join(repoRoot, "packages/canvas/bin/pstdio-canvas.ts"), "watch", "--root", root], {
      stdio: "inherit",
    });
    const list = async () => {
      const response = await request.post(
        `${baseURL}/v1/projects/${project.id}/extensions/commands/pstdio.canvas.command.list/execute`,
        { data: { source: "api", params: {} } },
      );
      const result = (await response.json()) as {
        outcome?: { value?: { canvases: { id: string; href: string }[] } };
      };
      return result.outcome?.value?.canvases ?? [];
    };
    await expect
      .poll(async () => (await list()).map((canvas) => canvas.id), { timeout: 30_000 })
      .toEqual(["src/button.canvas.tsx"]);

    await expect(page.getByText("Components", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
    await page.goto((await list())[0]!.href);
    const viewer = page.frameLocator('iframe[title="UI Canvas"]:visible');
    const frame = viewer.frameLocator('iframe[data-frame-ready="true"]');
    await expect(frame.getByRole("button", { name: "Version 1: Save" })).toBeVisible({ timeout: 30_000 });

    // A project font must load inside the opaque preview from its own offline build.
    const faces = await frame
      .locator("body")
      .evaluate(async () => (await document.fonts.load("16px CanvasFixture")).map((font) => font.status));
    expect(faces).toEqual(["loaded"]);
    writeProject(root, "Version 2");
    const button = frame.getByRole("button", { name: "Version 2: Save" });
    await expect(button).toBeVisible({ timeout: 30_000 });
    await expect(button).toHaveCSS("color", "rgb(0, 128, 0)");

    // Bun keeps a chunk's name when only its stylesheet changes; the frame must still reload.
    writeFileSync(join(root, "src/button.css"), ".button { color: rgb(255, 0, 0); }\n");
    await expect(frame.getByRole("button", { name: "Version 2: Save" })).toHaveCSS("color", "rgb(255, 0, 0)", {
      timeout: 30_000,
    });
    await expect(viewer.locator("[data-ui-canvas-error]")).toHaveCount(0);

    // Critical: saving is explicit, durable, and failures retain the frame's edits for retry.
    await viewer.locator("[data-canvas-select]").click();
    const parameters = viewer.getByRole("complementary", { name: "Frame editor" });
    await parameters.getByRole("button", { name: "Save", exact: true }).first().click();
    await viewer.getByRole("menuitemradio", { name: "Archive", exact: true }).click();
    await expect(frame.getByRole("button", { name: "Version 2: Archive" })).toBeVisible();
    const readValues = (file: string) => JSON.parse(readFileSync(join(root, "src", file), "utf8")).values;
    expect(readValues("default.json")).toEqual({ label: "Save" });
    await parameters.getByRole("textbox", { name: "Version name" }).fill("Alternate");
    await parameters.getByRole("button", { name: "Save as new version", exact: true }).click();
    await expect(parameters.getByRole("textbox", { name: "Version name" })).toHaveValue("");
    await expect(parameters.getByRole("alert")).toHaveCount(0);
    await expect.poll(() => readValues("alternate.json")).toEqual({ label: "Archive" });
    const selectVersion = async (current: string, next: string, file: string) => {
      await parameters.getByRole("button", { name: current, exact: true }).click();
      // The preview updates immediately, so wait for the choice to be stored before reloading.
      const [saved] = await Promise.all([
        page.waitForResponse((response) => {
          const url = new URL(response.url());
          return (
            response.request().method() === "PUT" &&
            url.pathname.endsWith(`/preferences/${encodeURIComponent("version:src/button.canvas.tsx#Primary")}`) &&
            url.searchParams.get("scope") === "device" &&
            response.request().postDataJSON()?.value === file
          );
        }),
        viewer.getByRole("menuitemradio", { name: next, exact: true }).click(),
      ]);
      expect(saved.ok(), `Saving version ${next} returned ${saved.status()}`).toBe(true);
    };
    await selectVersion("Alternate", "Default", "default.json");
    await expect(frame.getByRole("button", { name: "Version 2: Save" })).toBeVisible();
    await page.reload();
    await viewer.locator("[data-canvas-select]").click();
    await selectVersion("Default", "Alternate", "alternate.json");
    await expect(frame.getByRole("button", { name: "Version 2: Archive" })).toBeVisible();
    await page.reload();
    await expect(frame.getByRole("button", { name: "Version 2: Archive" })).toBeVisible();
    await viewer.locator("[data-canvas-select]").click();
    await parameters.getByRole("button", { name: "Archive", exact: true }).click();
    await viewer.getByRole("menuitemradio", { name: "Save", exact: true }).click();
    writeFileSync(join(root, "src/alternate.json"), "{}");
    await parameters.getByRole("button", { name: "Save", exact: true }).last().click();
    await expect(parameters.getByRole("alert")).toBeVisible();
    await expect(frame.getByRole("button", { name: "Version 2: Save" })).toBeVisible();
    writeFileSync(join(root, "src/alternate.json"), '{"name":"Alternate","values":{"label":"Archive"}}');
    await parameters.getByRole("button", { name: "Save", exact: true }).last().click();
    await expect.poll(() => readValues("alternate.json")).toEqual({ label: "Save" });
    expect(readValues("default.json")).toEqual({ label: "Save" });
  } finally {
    await stopChildProcess(watcher);
  }
});

// Critical: the Canvas entry must always list the current designs or show setup guidance, including
// after a design is removed while the person is on another page. An opened design keeps its state.
test("UI Canvas lists its designs and keeps an opened design's state without a blank page", async ({
  page,
  request,
  baseURL,
  canvasProject,
}) => {
  const { root } = canvasProject;
  let watcher: ChildProcess | undefined;
  try {
    writeProject(root, "Startup");
    writeFileSync(
      join(root, "src/secondary.canvas.tsx"),
      `export default { title: "Components/Secondary" };
export const Default = () => <label>Secondary canvas<input aria-label="Preview note" /></label>;
`,
    );
    writeFileSync(
      join(root, "src/third.canvas.tsx"),
      'export default { title: "Components/Third" }; export const Example = () => <button>Third design</button>;',
    );
    mkdirSync(join(root, "node_modules"));
    for (const name of ["react", "react-dom"])
      symlinkSync(join(import.meta.dirname, "../../node_modules", name), join(root, "node_modules", name), "dir");
    const created = await request.post(`${baseURL}/v1/projects`, {
      data: folderProjectInput({ name: "Canvas startup" }, root),
    });
    expect(created.ok(), await created.text()).toBe(true);
    const project = (await created.json()) as { id: string };
    canvasProject.projectId = project.id;
    await page.addInitScript(() => localStorage.setItem("onboarding-complete", "true"));
    await page.goto(`/projects/${project.id}/extensions/pstdio.canvas/canvases`);
    const viewer = page.frameLocator('iframe[title="UI Canvas"]:visible');
    const main = page.locator('[data-workbench-panel="main"]');
    const openCanvas = page.getByRole("option", { name: "UI Canvas", exact: true });
    const home = page.getByRole("option", { name: "Home", exact: true });
    const design = (name: string) => main.getByRole("option", { name, exact: true });
    const openDesign = async (name: string) => {
      await openCanvas.click();
      await design(name).click();
      await expect(page).toHaveURL(/canvases\/design/);
    };
    // Search moves straight between designs, so one viewer serves them.
    const switchDesign = async (name: string) => {
      await page.getByRole("option", { name: "Search", exact: true }).click();
      const search = page.getByRole("dialog");
      await search.getByRole("textbox").fill(name);
      await search.getByText(name, { exact: true }).first().click();
      await expect(search).toBeHidden();
    };
    await expect(main.getByText("Start the canvas watcher", { exact: true })).toBeVisible();
    watcher = spawn("bun", [join(repoRoot, "packages/canvas/bin/pstdio-canvas.ts"), "watch", "--root", root], {
      stdio: "inherit",
    });
    await expect(design("Button")).toBeVisible({ timeout: 30_000 });
    await openDesign("Button");
    const frame = viewer.frameLocator('iframe[data-frame-ready="true"]:visible');
    await expect(frame.getByRole("button", { name: "Startup: Save" })).toBeVisible();
    await expect(main.getByRole("tablist")).toHaveCount(0);
    const viewerDocument = await viewer.locator("html").elementHandle();
    await switchDesign("Secondary");
    await expect(frame.getByRole("textbox", { name: "Preview note" })).toBeVisible();
    await expect(main.getByRole("tablist")).toHaveCount(0);
    // The same live viewer owns the shared asset cache, while each example has its own sandbox.
    expect(await viewer.locator("html").evaluate((element, previous) => element === previous, viewerDocument)).toBe(
      true,
    );
    await expect(viewer.locator("iframe[data-frame-ready]:visible")).toHaveAttribute(
      "sandbox",
      "allow-scripts allow-forms",
    );
    await viewerDocument.dispose();
    await viewer.locator("[data-canvas-select]:visible").click();
    await frame.getByRole("textbox", { name: "Preview note" }).fill("Keep this draft");
    await switchDesign("Button");
    await expect(frame.getByRole("button", { name: "Startup: Save" })).toBeVisible();
    await switchDesign("Secondary");
    await expect(frame.getByRole("textbox", { name: "Preview note" })).toHaveValue("Keep this draft");
    await switchDesign("Third");
    await expect(frame.getByRole("button", { name: "Third design" })).toBeVisible();
    await expect(viewer.locator("iframe[data-frame-ready]")).toHaveCount(2);
    await expect(viewer.locator('iframe[data-frame-story^="src/button.canvas.tsx#"]')).toHaveCount(0);
    await switchDesign("Secondary");
    await expect(frame.getByRole("textbox", { name: "Preview note" })).toHaveValue("Keep this draft");
    // Button was evicted. Leave during its next asset request and reopen the design.
    const loading = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    await page.route(
      "**/pstdio.canvas.command.preview.assets/execute",
      async (route) => {
        loading.resolve();
        await resume.promise;
        await route.continue();
      },
      { times: 1 },
    );
    try {
      await switchDesign("Button");
      await loading.promise;
      await home.click();
      await expect(page).not.toHaveURL(/canvases/);
      const settled = page.waitForResponse("**/pstdio.canvas.command.preview.assets/execute");
      resume.resolve();
      await (await settled).finished();
      await openDesign("Button");
    } finally {
      resume.resolve();
    }
    await expect(frame.getByRole("button", { name: "Startup: Save" })).toBeVisible();
    await openDesign("Secondary");
    await expect(frame.getByRole("textbox", { name: "Preview note" })).toBeVisible();
    // Reload the chosen design, then reopen it through project navigation.
    await page.reload();
    await expect(frame.getByRole("textbox", { name: "Preview note" })).toBeVisible();
    await home.click();
    await openDesign("Secondary");
    await expect(frame.getByRole("textbox", { name: "Preview note" })).toBeVisible();
    await frame.getByRole("textbox", { name: "Preview note" }).fill("Draft across project navigation");
    // The list replaces the design in Main; another design must not discard this one's draft.
    await openDesign("Button");
    await expect(frame.getByRole("button", { name: "Startup: Save" })).toBeVisible();
    await openDesign("Secondary");
    await expect(frame.getByRole("textbox", { name: "Preview note" })).toHaveValue("Draft across project navigation");
    const designViewer = await page.locator('iframe[title="UI Canvas"]:visible').elementHandle();
    const retainedDesign = await designViewer!.contentFrame();
    await designViewer!.dispose();
    await home.click();
    // A build while the design is hidden must not replace its retained draft with a closed-viewer error.
    writeFileSync(
      join(root, "src/third.canvas.tsx"),
      'export default { title: "Components/Updated Third" }; export const Example = () => <button>Third design</button>;',
    );
    await expect
      .poll(async () => {
        const response = await request.post(
          `${baseURL}/v1/projects/${project.id}/extensions/commands/pstdio.canvas.command.list/execute`,
          { data: { source: "api", params: {} } },
        );
        const result = await response.json();
        return result.outcome?.value?.canvases.map((canvas: { name: string }) => canvas.name);
      })
      .toContain("Updated Third");
    await expect(openCanvas).toBeVisible();
    await expect(retainedDesign!.locator("[data-ui-canvas-build-error]")).toHaveCount(0);
    await openCanvas.click();
    await expect(design("Updated Third")).toBeVisible();
    await openDesign("Secondary");
    await expect(frame.getByRole("textbox", { name: "Preview note" })).toHaveValue("Draft across project navigation");
    const removedUrl = page.url();
    await home.click();
    rmSync(join(root, "src/secondary.canvas.tsx"));
    await expect
      .poll(async () => {
        const response = await request.post(
          `${baseURL}/v1/projects/${project.id}/extensions/commands/pstdio.canvas.command.list/execute`,
          { data: { source: "api", params: {} } },
        );
        const result = await response.json();
        return result.outcome?.value?.canvases.map((canvas: { id: string }) => canvas.id);
      })
      .toEqual(["src/button.canvas.tsx", "src/third.canvas.tsx"]);
    // Hidden views suspend reads. The list must be current when Canvas is reopened.
    await expect(openCanvas).toBeVisible();
    await expect(page).not.toHaveURL(/canvases/);
    await openCanvas.click();
    await expect(design("Button")).toBeVisible();
    await expect(design("Secondary")).toHaveCount(0);
    // An old link returns to the list instead of opening another design.
    await page.goto(removedUrl);
    await expect(page).toHaveURL(/canvases$/);
    await expect(design("Button")).toBeVisible();
  } finally {
    await stopChildProcess(watcher);
  }
});
