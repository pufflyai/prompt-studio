import { applyRuntimeEnvironment } from "pst-paths";
import { hideBin } from "yargs/helpers";
import { bindCliOutput } from "./features/cli-output";
import { CLI_VERSION } from "./features/cli-version";
import { rawValueFor } from "./features/extensions/extension-command-routing";
import { desktopServeOptions } from "./features/runtime/desktop-serve";

const rawArgs = hideBin(process.argv);

// Fast path: answer `--version` without loading the rest of the CLI. Everything
// else lives in `./cli-main`, imported lazily so trivial invocations don't pay
// for the full command graph (see runCli's doc comment).

if (rawArgs.length === 1 && (rawArgs[0] === "--version" || rawArgs[0] === "-v")) {
  process.stdout.write(`${CLI_VERSION}\n`);
  process.exit(0);
}

if (rawArgs.length === 1 && rawArgs[0] === "extension-input-inspector") {
  const { runExtensionInputInspector } = await import("pst-api/extension-input-inspector");
  await runExtensionInputInspector();
} else if (rawArgs.length === 1 && rawArgs[0] === "extension-watch-worker") {
  const { runExtensionWatchWorker } = await import("pst-api/extension-watch-worker");
  runExtensionWatchWorker();
} else if (rawArgs.length === 1 && rawArgs[0] === "extension-backend-worker") {
  // Extension backend code runs here, outside the API process and without its environment secrets.
  const { runBackendWorker } = await import("pst-extensions/preparation-server");
  runBackendWorker();
} else if (rawArgs.length === 1 && rawArgs[0] === "extension-bundler") {
  // Bundling can run extension macros, so it runs here with the extension's environment, not the host's.
  const { runBundleChild } = await import("pst-extensions/preparation-server");
  await runBundleChild();
} else if (rawArgs.length === 1 && rawArgs[0] === "performance-observer") {
  // The desktop's private sampler must answer its first probe without loading
  // commands, the API, and embedded extension assets alongside the starting app.
  const { runProcessObserver } = await import("./features/performance/process-observer");
  await runProcessObserver();
} else if (rawArgs[0] === "serve") {
  applyRuntimeEnvironment(process.env, rawValueFor(rawArgs, "api-port"));
  const { exit } = bindCliOutput();
  const { shouldLoadEmbedManifest } = await import("./features/should-load-embed-manifest");
  if (shouldLoadEmbedManifest()) await import("./_embed-manifest.generated");
  const desktop = desktopServeOptions(rawArgs);
  if (desktop) {
    const { handler } = await import("./adapters/cli/commands/serve");
    try {
      await handler(desktop);
    } catch (error) {
      console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
      await exit(1);
    }
  } else {
    const [{ createCliParser, parseCli }, serve] = await Promise.all([
      import("./cli-parser"),
      import("./adapters/cli/commands/serve"),
    ]);
    await parseCli(createCliParser(rawArgs).command(serve), exit);
  }
} else {
  applyRuntimeEnvironment(process.env, rawValueFor(rawArgs, "api-port"));
  // Bind before importing commands: their defaults capture `console.log` when they load.
  const { exit } = bindCliOutput();
  const { runCli } = await import("./cli-main");
  await runCli(rawArgs, exit);
}
