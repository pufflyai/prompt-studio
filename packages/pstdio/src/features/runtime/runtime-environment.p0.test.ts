import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveAutostartEnvironment, resolveRuntimeEnvironment } from "./runtime-environment";

for (const shell of ["/bin/bash", "/bin/zsh", "/bin/csh", "/bin/tcsh"]) {
  test.skipIf(process.platform === "win32" || !existsSync(shell))(
    `loads interactive and login PATH configuration from ${shell}`,
    async () => {
      const home = mkdtempSync(join(tmpdir(), "desktop-login-shell-"));
      const interactivePath = join(home, "interactive tools");
      const loginPath = join(home, "login tools");
      writeFileSync(join(home, ".bashrc"), 'export PATH="$HOME/interactive tools:$PATH"\n');
      writeFileSync(join(home, ".bash_profile"), 'source "$HOME/.bashrc"\nexport PATH="$HOME/login tools:$PATH"\n');
      writeFileSync(join(home, ".zshrc"), 'export PATH="$HOME/interactive tools:$PATH"\n');
      writeFileSync(join(home, ".zprofile"), 'export PATH="$HOME/login tools:$PATH"\n');
      writeFileSync(join(home, ".cshrc"), 'setenv PATH "$HOME/interactive tools:$PATH"\n');
      writeFileSync(join(home, ".login"), 'setenv PATH "$HOME/login tools:$PATH"\n');
      try {
        // Allow cold shells to start and leave time for process cleanup before the test deadline.
        const env = await resolveRuntimeEnvironment(AbortSignal.timeout(5_000), {
          HOME: home,
          ZDOTDIR: home,
          SHELL: shell,
          PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
        });
        expect(env.PATH?.split(":")).toContain(interactivePath);
        expect(env.PATH?.split(":")).toContain(loginPath);
      } finally {
        rmSync(home, { recursive: true, force: true });
      }
    },
    10_000,
  );
}

test("preserves the inherited Windows environment", async () => {
  const env = { PATH: "C:\\tools;C:\\Windows", PSTDIO_HOME: "C:\\runtime", SHELL: "/missing-shell" };
  expect(await resolveRuntimeEnvironment(new AbortController().signal, env, "win32")).toEqual(env);
});

test.skipIf(process.platform === "win32")("reports a shell that cannot start", async () => {
  await expect(resolveRuntimeEnvironment(new AbortController().signal, { SHELL: "/missing-shell" })).rejects.toThrow(
    "Could not load the executable search path from /missing-shell",
  );
});

test.skipIf(!existsSync("/bin/zsh"))(
  "a runtime started by a background job finds the login shell's tools",
  async () => {
    const home = mkdtempSync(join(tmpdir(), "autostart-path-"));
    writeFileSync(join(home, ".zshrc"), 'export PATH="$HOME/.bun/bin:$PATH"\n');
    const job = { HOME: home, ZDOTDIR: home, SHELL: "/bin/zsh", PATH: "/job/bin:/usr/bin:/bin" };
    try {
      const path = (await resolveAutostartEnvironment(job, "darwin")).PATH?.split(":");
      expect(path?.slice(0, 3)).toEqual(["/job/bin", "/usr/bin", "/bin"]);
      expect(path).toContain(join(home, ".bun/bin"));
      expect((await resolveAutostartEnvironment({ ...job, SHELL: "/missing-shell" }, "darwin")).PATH).toBe(job.PATH);
      const terminal = { ...job, TERM: "xterm-256color" };
      expect(await resolveAutostartEnvironment(terminal, "darwin")).toEqual(terminal);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  },
);
