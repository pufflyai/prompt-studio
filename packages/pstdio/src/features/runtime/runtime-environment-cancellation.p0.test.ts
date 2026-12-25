import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveRuntimeEnvironment } from "./runtime-environment";

const isRunning = (pid: number) => {
  const status = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim();
  // A terminated orphan may briefly remain until the system reaps it.
  return status !== "" && !status.startsWith("Z");
};

for (const shell of ["/bin/bash", "/bin/zsh"]) {
  test.skipIf(process.platform === "win32" || !existsSync(shell))(
    `cancels ${shell} startup and terminates its child`,
    async () => {
      const home = mkdtempSync(join(tmpdir(), "desktop-shell-processes-"));
      const startup =
        'printf "%s" "$$" > "$HOME/shell.pid"\n/bin/sleep 30 &\nprintf "%s" "$!" > "$HOME/child.pid"\nwait\n';
      const bash = shell === "/bin/bash";
      writeFileSync(join(home, bash ? ".bashrc" : ".zshrc"), startup);
      const fixtureShell = bash ? join(home, "bash") : shell;
      if (bash) {
        // Give Bash the fixture directly so a system login profile cannot move HOME first.
        writeFileSync(fixtureShell, '#!/bin/sh\nexec /bin/bash --noprofile --rcfile "$ZDOTDIR/.bashrc" "$@"\n', {
          mode: 0o700,
        });
      }
      const controller = new AbortController();
      const reason = new Error("Runtime startup cancelled");
      const outcome = resolveRuntimeEnvironment(controller.signal, {
        HOME: home,
        ZDOTDIR: home,
        SHELL: fixtureShell,
        PATH: "/usr/bin:/bin:/usr/sbin:/sbin",
      }).catch((error) => error);
      const readPids = () =>
        ["shell.pid", "child.pid"]
          .map((name) => {
            const path = join(home, name);
            return existsSync(path) ? Number(readFileSync(path, "utf8")) : 0;
          })
          .filter((pid) => pid > 0);
      let pids: number[] = [];
      try {
        // A busy runner can take over a second to start the shell before cancellation is tested.
        const startupDeadline = performance.now() + 5_000;
        while (performance.now() < startupDeadline) {
          pids = readPids();
          if (pids.length === 2) break;
          await Bun.sleep(10);
        }
        expect(pids).toHaveLength(2);
        expect(pids.every(isRunning)).toBe(true);
        controller.abort(reason);
        expect(await outcome).toBe(reason);
        // Parent close can precede a killed descendant's final OS exit transition.
        for (let attempt = 0; attempt < 100 && pids.some(isRunning); attempt++) {
          await Bun.sleep(10);
        }
        expect(pids.filter(isRunning)).toEqual([]);
      } finally {
        controller.abort(reason);
        for (const pid of readPids()) {
          try {
            process.kill(pid, "SIGKILL");
          } catch {}
        }
        await outcome;
        rmSync(home, { recursive: true, force: true });
      }
    },
    10_000,
  );
}

test.skipIf(process.platform === "win32")(
  "cancellation releases stdout held by a detached shell descendant",
  async () => {
    const home = mkdtempSync(join(tmpdir(), "pst-detached-shell-"));
    const shell = join(home, "shell");
    const pidFile = join(home, "daemon.pid");
    writeFileSync(
      shell,
      `#!/bin/sh
exec "$BUN" -e '
  const fs = require("node:fs");
  const child = require("node:child_process").spawn("/bin/sleep", ["30"], {detached:true, stdio:["ignore","inherit","ignore"]});
  child.unref();
  // The test treats the file appearing as proof that the PID is ready to read.
  fs.writeFileSync("daemon.pid.tmp", String(child.pid));
  fs.renameSync("daemon.pid.tmp", "daemon.pid");
'
`,
      { mode: 0o700 },
    );
    const controller = new AbortController();
    const outcome = resolveRuntimeEnvironment(controller.signal, {
      HOME: home,
      SHELL: shell,
      BUN: process.execPath,
    }).catch((error) => error);
    try {
      for (let i = 0; i < 300 && !existsSync(pidFile); i++) await Bun.sleep(10);
      expect(existsSync(pidFile)).toBe(true);
      const pid = Number(readFileSync(pidFile, "utf8"));
      controller.abort();
      expect(await Promise.race([outcome, Bun.sleep(500).then(() => "still waiting")])).toBe(controller.signal.reason);
      expect(isRunning(pid)).toBe(true);
    } finally {
      controller.abort();
      if (existsSync(pidFile)) {
        const pid = Number(readFileSync(pidFile, "utf8"));
        if (pid > 0 && isRunning(pid)) process.kill(pid, "SIGKILL");
      }
      rmSync(home, { recursive: true, force: true });
    }
  },
  6000,
);
