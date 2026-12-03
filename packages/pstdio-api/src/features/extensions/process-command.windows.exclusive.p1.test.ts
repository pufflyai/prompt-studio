import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import cmdShim from "cmd-shim";
import { createInvocationScope } from "pstdio-extensions";
import { createProcessApi } from "./extension-process-api";
import { resolveProcessCommand } from "./process-command";

const run = async (command: readonly string[], prefix: string) => {
  const resolved = resolveProcessCommand(command, (name) => Bun.which(name, { PATH: prefix }));
  // Bun.which reads the startup PATH. Route this call to the isolated fixture
  // while retaining the process API's environment, spawning and output handling.
  const api = createProcessApi({
    spawner: ((_command, options) =>
      Bun.spawn(resolved.argv, {
        ...options,
        windowsVerbatimArguments: resolved.windowsVerbatimArguments,
      })) as typeof Bun.spawn,
  });
  const { stdout, stderr, exitCode } = await api.run({ command: [...command] });
  return { exitCode, stdout: stdout.trim(), stderr: stderr.trim() };
};

for (const directory of ["user", "User Name & Tools"]) {
  test.skipIf(process.platform !== "win32")(`runs npm OpenCode commands from ${directory}`, async () => {
    const root = mkdtempSync(join(tmpdir(), "opencode-npm-"));
    const prefix = join(root, directory, "AppData", "Roaming", "npm");
    const bin = join(prefix, "node_modules", "opencode-ai", "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(
      join(bin, "opencode.cjs"),
      'console.log(process.argv[2] === "--version" ? "1.18.34" : JSON.stringify(process.argv.slice(2)));',
    );
    // npm command shims pass their arguments through a second cmd.exe parse.
    writeFileSync(
      join(prefix, "opencode.cmd"),
      `@ECHO off\r\n"${process.execPath}" "%~dp0\\node_modules\\opencode-ai\\bin\\opencode.cjs" %*\r\n`,
    );
    writeFileSync(join(prefix, "opencode.ps1"), 'throw "Use the sibling command shim"');
    writeFileSync(join(prefix, "opencode"), "#!/bin/sh\nexit 1\n");
    try {
      expect(await run(["opencode", "--version"], prefix)).toEqual({
        exitCode: 0,
        stdout: "1.18.34",
        stderr: "",
      });
      expect(await run(["opencode", "models", "--verbose"], prefix)).toEqual({
        exitCode: 0,
        stdout: '["models","--verbose"]',
        stderr: "",
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}

test.skipIf(process.platform !== "win32")(
  "keeps npm shim arguments intact without running shell operators",
  async () => {
    const root = mkdtempSync(join(tmpdir(), "npm-command-"));
    const prefix = join(root, "npm");
    mkdirSync(prefix);
    writeFileSync(join(prefix, "probe.cjs"), "console.log(JSON.stringify(process.argv.slice(2)));");
    writeFileSync(join(prefix, "probe.cmd"), `@ECHO off\r\n"${process.execPath}" "%~dp0\\probe.cjs" %*\r\n`);
    const args = ["a & b", "x|y", "(value)", "a^b", 'say "hello"', "C:\\folder with spaces\\"];

    try {
      expect(await run(["probe", ...args], prefix)).toEqual({
        exitCode: 0,
        stdout: JSON.stringify(args),
        stderr: "",
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);

const roots: string[] = [];
afterEach(async () => {
  // Apply ADR 0039's asynchronous cleanup policy while Windows releases executable handles.
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

const fixture = (directory: string, name = "node") => {
  // Child processes report resolved paths, so compare against the resolved temp folder.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "process-command-")));
  roots.push(root);
  const prefix = join(root, directory);
  const bin = join(prefix, "node_modules", "fixture");
  mkdirSync(bin, { recursive: true });
  const script = join(bin, `${name}.cjs`);
  writeFileSync(script, "console.log('fixture')");
  const command = join(prefix, `${name}.cmd`);
  writeFileSync(command, `@echo off\r\n"${process.execPath}" "%~dp0\\node_modules\\fixture\\${name}.cjs" %*\r\n`);
  return { prefix, command, script };
};

test.skipIf(process.platform !== "win32")(
  "reports npm wrappers broken by an ampersand in their install path",
  async () => {
    const { command, script } = fixture("npm & tools", "discovery-cli");
    writeFileSync(script, "#!/usr/bin/env node\nconsole.log('fixture')");
    await cmdShim(script, command.replace(/\.cmd$/, ""));
    // cmd-shim 7 assigns %~dp0 without quotes. Run it directly to establish that
    // this installation is broken even outside the extension process launcher.
    const child = Bun.spawn([process.env.ComSpec ?? "cmd.exe", "/d", "/s", "/c", `""${command}" --version"`], {
      stdout: "pipe",
      stderr: "pipe",
      windowsVerbatimArguments: true,
    });
    const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    expect(exitCode).not.toBe(0);
    expect(stderr).toContain("MODULE_NOT_FOUND");
    const result = await createProcessApi().run({ command: [command, "--version"] });
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("MODULE_NOT_FOUND");
  },
);

test.skipIf(process.platform !== "win32")(
  "honors per-call PATHEXT and prefers a runnable PowerShell sibling",
  async () => {
    const { prefix, command } = fixture("custom", "discovery-cli");
    writeFileSync(join(prefix, "discovery-cli.bat"), "@echo batch\r\n");
    writeFileSync(join(prefix, "discovery-cli.ps1"), 'throw "Use the sibling wrapper"');
    const api = createProcessApi();
    const run = (PATHEXT: string) => api.run({ command: ["discovery-cli"], env: { PATH: prefix, PATHEXT } });
    expect((await run(".BAT;.CMD")).stdout.trim()).toBe("batch");
    expect((await run(".PS1;.CMD;.BAT")).stdout.trim()).toBe("fixture");
    expect((await api.run({ command: [command.replace(/\.cmd$/, ".ps1")] })).stdout.trim()).toBe("fixture");
  },
);

test.skipIf(process.platform !== "win32")(
  "runs a standalone PowerShell script",
  async () => {
    const { prefix } = fixture("PowerShell Å tools");
    const script = join(prefix, "only.ps1");
    const started = join(prefix, "started");
    writeFileSync(
      script,
      `[System.IO.File]::WriteAllText([System.IO.Path]::Combine($PSScriptRoot, 'started'), 'started')\nWrite-Output "1.2.3"`,
    );
    const startedAt = performance.now();
    try {
      const result = await createProcessApi().run({ command: [script], timeoutMs: 30_000 });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.stdout.trim()).toBe("1.2.3");
    } finally {
      console.error(
        `[PowerShell probe] elapsed=${Math.round(performance.now() - startedAt)}ms scriptStarted=${existsSync(started)}`,
      );
    }
  },
  45_000,
);

const stream = async (command: string[], env: Record<string, string>, powerShellStarted?: string) => {
  const scope = createInvocationScope({ logger: { info() {}, warn() {}, error() {} } });
  const child = createProcessApi({ scope }).spawn({ command, env });
  let phase = "waiting for the process to start";
  let exitStatus: unknown = "pending";
  const seenEvents: string[] = [];
  void child.exited.then((exit) => {
    exitStatus = exit;
  });
  const collect = async () => {
    await child.started;
    phase = "closing stdin";
    // These output-only commands have no more input for an inherited pipe.
    await child.end();
    phase = "collecting events";
    const events = await Array.fromAsync(child.events(), (event) => {
      seenEvents.push(event.type);
      return event;
    });
    const output = (type: "stdout" | "stderr") =>
      Buffer.concat(events.flatMap((event) => (event.type === type ? [event.data] : [])))
        .toString()
        .trim();
    phase = "waiting for exit status";
    const exit = await child.exited;
    phase = "waiting for the process tree to exit";
    await child.treeExited;
    expect(events.at(-1)).toEqual({ type: "exit", exit });
    return { stdout: output("stdout"), stderr: output("stderr"), exit };
  };
  const deadline = Promise.withResolvers<never>();
  // Leave time for the owner's five-second process-job cleanup before Bun's 45-second deadline.
  const timer = powerShellStarted
    ? setTimeout(() => {
        const scriptPhase = existsSync(powerShellStarted) ? readFileSync(powerShellStarted, "utf8") : "not started";
        const reported = JSON.stringify({ scriptPhase, seenEvents, exitStatus });
        deadline.reject(new Error(`PowerShell stream stalled while ${phase}: ${reported}`));
      }, 38_000)
    : undefined;
  try {
    return await Promise.race([collect(), deadline.promise]);
  } finally {
    clearTimeout(timer);
    await scope.close();
  }
};

test.skipIf(process.platform !== "win32")(
  "streams an npm command shim from a custom PATH with its arguments intact",
  async () => {
    const { prefix, script } = fixture("User Name & Tools", "stream-probe");
    writeFileSync(
      script,
      "process.stdout.write(JSON.stringify(process.argv.slice(2))); process.stderr.write('command shim stderr');",
    );
    writeFileSync(join(prefix, "stream-probe.ps1"), 'throw "Use the sibling command shim"');
    const args = ["a & b", "x|y", "(value)", "a^b", 'say "hello"', "C:\\folder with spaces\\"];
    expect(await stream(["stream-probe", ...args], { PATH: prefix, PATHEXT: ".PS1;.CMD" })).toEqual({
      stdout: JSON.stringify(args),
      stderr: "command shim stderr",
      exit: { code: 0, signal: null },
    });
  },
);

for (let sample = 1; sample <= 8; sample++) {
  for (const stdout of ['Write-Output "1.2.3"', '[Console]::Out.WriteLine("1.2.3")']) {
    test.skipIf(process.platform !== "win32")(
      `streams a standalone PowerShell script from a custom PATH (${stdout}, sample ${sample})`,
      async () => {
        const { prefix } = fixture("PowerShell Å tools");
        const started = join(prefix, "stream-started");
        writeFileSync(
          join(prefix, "stream-only.ps1"),
          `$stage = [System.IO.Path]::Combine($PSScriptRoot, 'stream-started')
[System.IO.File]::WriteAllText($stage, 'before stdout')
${stdout}
[System.IO.File]::WriteAllText($stage, 'after stdout')
[Console]::Error.WriteLine("PowerShell stderr")
[System.IO.File]::WriteAllText($stage, 'script finished')`,
        );
        const systemRoot = process.env.SystemRoot ?? process.env.WINDIR;
        if (!systemRoot) throw new Error("Windows system directory is unavailable for the PowerShell fixture.");
        const env = {
          PATH: `${prefix};${process.env.PATH ?? ""}`,
          PATHEXT: ".PS1",
          PSModulePath: join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "Modules"),
        };
        expect(await stream(["stream-only"], env, started)).toEqual({
          stdout: "1.2.3",
          stderr: "PowerShell stderr",
          exit: { code: 0, signal: null },
        });
      },
      45_000,
    );
  }
}
