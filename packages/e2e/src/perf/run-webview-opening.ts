import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../../..");
const mac = process.platform === "darwin";
const windows = process.platform === "win32";
const name = process.platform === "linux" ? "prompt-studio" : "Prompt Studio";
const packageRoot = join(root, "clients/desktop/out", `${name}-${process.platform}-${process.arch}`);
const contents = mac ? join(packageRoot, `${name}.app`, "Contents") : packageRoot;
const command = ["bun", "--conditions=source", join(import.meta.dirname, "webview-opening.diagnostic.ts")];
const child = Bun.spawn(
  process.platform === "linux" && !process.env.DISPLAY ? ["xvfb-run", "-a", ...command] : command,
  {
    cwd: root,
    env: {
      ...process.env,
      PSTDIO_DESKTOP_EXECUTABLE: mac
        ? join(contents, "MacOS", name)
        : join(contents, `${name}${windows ? ".exe" : ""}`),
      E2E_PACKAGED_BINARY_PATH: join(
        contents,
        mac ? "Resources" : "resources",
        "bin",
        windows ? "pstdio.exe" : "pstdio",
      ),
    },
    stdout: "inherit",
    stderr: "inherit",
  },
);
process.exit(await child.exited);
