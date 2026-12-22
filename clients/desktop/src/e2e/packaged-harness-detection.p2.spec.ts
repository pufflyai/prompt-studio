import { execFileSync } from "node:child_process";
import { existsSync, linkSync, mkdirSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "@playwright/test";
import { test } from "../testing/packaged-fixture";
import {
  createPackagedHome,
  disposePackagedApp,
  launchPackagedApp,
  type PackagedApp,
  runPackagedCli,
  waitForExit,
} from "./packaged-app-helpers";
import { createPackagedProject, openPackagedProject } from "./packaged-project-helpers";

const environments = process.platform === "win32" ? ["Windows PATH"] : ["/bin/bash", "/bin/csh", "/bin/tcsh"];
// The oldest versions each harness accepts, so detection proves its minimum stays supported.
const versions = { codex: "codex-cli 0.157.0", claude: "2.1.251 (Claude Code)", opencode: "2.2.5" };
const executableSuffix = process.platform === "win32" ? ".exe" : "";
const sessionsPath = dirname(fileURLToPath(import.meta.resolve("session-browser/refs")));

// Whole-case allowance includes cold project/tool preparation and owned cleanup (PS-1232).
test.setTimeout(120_000);

for (const shell of environments) {
  test(`selects installed harnesses after a desktop launch with ${shell}`, async () => {
    test.skip(process.platform !== "win32" && !existsSync(shell), `${shell} is not available on this platform.`);
    const home = createPackagedHome();
    const toolsPath = join(home, "agent tools");
    mkdirSync(toolsPath);
    // A compiled executable stands in for each CLI, so Windows PATH lookup finds a real .exe too.
    const source = join(home, "fake-harness.ts");
    writeFileSync(
      source,
      `console.log(${JSON.stringify(versions)}[require("node:path").parse(process.execPath).name]);\n`,
    );
    const compiled = join(home, `fake-harness${executableSuffix}`);
    execFileSync("bun", ["build", "--compile", "--outfile", compiled, source]);
    for (const executable of Object.keys(versions)) {
      // Each probe still launches a real executable. Share its bytes instead of copying
      // the bundled runtime three times immediately before Windows starts the probes.
      linkSync(compiled, join(toolsPath, `${executable}${executableSuffix}`));
    }
    writeFileSync(join(home, ".bash_profile"), 'source "$HOME/.bashrc"\n');
    writeFileSync(join(home, ".bashrc"), 'export PATH="$HOME/agent tools:$PATH"\n');
    writeFileSync(join(home, ".zshrc"), 'export PATH="$HOME/agent tools:$PATH"\n');
    writeFileSync(join(home, ".cshrc"), 'setenv PATH "$HOME/agent tools:$PATH"\n');
    const harnessPackages = ["harness-codex", "harness-claude-code", "harness-open-code"];
    let app: PackagedApp | null = null;
    try {
      app = await launchPackagedApp(home, {
        PSTDIO_LOG_LEVEL: "info",
        PATH:
          process.platform === "win32"
            ? `${toolsPath}${delimiter}${process.env.PATH}`
            : "/usr/bin:/bin:/usr/sbin:/sbin",
        SHELL: shell,
        ZDOTDIR: home,
        PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify({
          defaultExtensions: [
            ...harnessPackages.map((installName) => ({
              installName,
              source: resolve(import.meta.dirname, "../../../../extensions", installName),
              skipInstall: true,
            })),
            { source: sessionsPath, installName: "pstdio-session-browser", skipInstall: true },
          ],
        }),
      });
      const agents = await app.page.evaluate(async () => {
        const response = await fetch("/v1/agents/info", {
          headers: { authorization: `Bearer ${localStorage.getItem("pstdio.browserSession")}` },
        });
        return { status: response.status, body: await response.json() };
      });
      expect(agents.status).toBe(200);
      expect(agents.body).toHaveLength(3);
      expect(agents.body).toEqual(
        expect.arrayContaining(
          ["Codex", "Claude Code", "OpenCode"].map((name) =>
            expect.objectContaining({ name, availability: { type: "INSTALLED" } }),
          ),
        ),
      );
      const cli = await runPackagedCli(home, ["agents", "list"]);
      expect(cli.exitCode).toBe(0);
      expect(cli.stdout).toContain("Codex");
      expect(cli.stdout.match(/\byes\b/g)).toHaveLength(3);
      const project = await createPackagedProject(app, "Harness selection");
      await openPackagedProject(app.page, project);
      await app.page.emulateMedia({ reducedMotion: "reduce" });
      const sidenav = app.page.locator('[data-workbench-region="sidenav"]');
      await sidenav.getByRole("option", { name: "Sessions", exact: true }).click();
      const side = app.page.locator('[data-workbench-panel="side"]');
      await expect(side.getByRole("tab", { name: "Sessions", exact: true })).toBeVisible();
      await side.getByRole("listbox").getByText("Sessions", { exact: true }).hover();
      await side.getByRole("button", { name: "New session", exact: true }).click();
      await side.getByRole("button", { name: "Close Sessions", exact: true }).click();
      await expect(side.getByRole("tab", { name: "Sessions", exact: true })).toBeHidden();
      const main = app.page.getByLabel("Main", { exact: true });
      const modelMenu = main.getByRole("button", { name: "Select model", exact: true });
      await expect(modelMenu).not.toContainText("Loading");
      for (const name of ["Claude Code", "OpenCode", "Codex"]) {
        await modelMenu.click();
        await app.page.getByRole("menuitem", { name: "Select harness", exact: true }).click({ timeout: 5_000 });
        const option = app.page.getByTestId("workspace-agent-options").getByRole("menuitem", { name, exact: true });
        await expect(option).toBeEnabled();
        await option.click();
        // Selecting a harness leaves the model menu open over the conversation. Toggle it with its own button.
        await modelMenu.click();
        await expect(app.page.getByRole("menuitem", { name: "Select harness", exact: true })).not.toBeVisible();
        await modelMenu.click();
        await expect(app.page.getByRole("menuitem", { name: "Select harness", exact: true })).toContainText(name);
        await modelMenu.click();
        await expect(app.page.getByRole("menuitem", { name: "Select harness", exact: true })).not.toBeVisible();
      }
      await modelMenu.click();
      await app.page.getByRole("menuitem", { name: "Select harness", exact: true }).click();
      await test.info().attach("selectable-harnesses", { body: await app.page.screenshot(), contentType: "image/png" });
      await app.finishTrace();
      const closed = runPackagedCli(home, ["close"]);
      await waitForExit(app.child);
      expect((await closed).exitCode).toBe(0);
    } finally {
      await disposePackagedApp(app);
    }
  });
}
