import { execFile } from "node:child_process";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { promisify } from "node:util";
import { packExtensionSource } from "pst-extensions/distribution";

const run = promisify(execFile);

// Keep the unpublished Records SDK inside the pilot source so frozen installs are portable.
export const packPilotStarter = async (root: string, path: string) => {
  const temp = await mkdtemp(join(tmpdir(), "pst-starter-"));
  try {
    await cp(path, temp, { recursive: true, filter: (file) => !["node_modules", ".git"].includes(basename(file)) });
    const file = join(temp, "package.json");
    const manifest = await Bun.file(file).json();
    if (manifest.dependencies?.["@pstdio/sdk"]) {
      const archive = "pilot-sdk.tar.gz";
      await run(process.execPath, ["pm", "pack", "--filename", join(temp, archive)], {
        cwd: join(root, "packages/sdk/.publish"),
      });
      const dependency = `file:./${archive}`;
      manifest.dependencies["@pstdio/sdk"] = dependency;
      manifest.overrides = { ...manifest.overrides, "@pstdio/sdk": dependency };
      await Bun.write(file, JSON.stringify(manifest));
      await run(process.execPath, ["install", "--lockfile-only", "--ignore-scripts"], { cwd: temp });
    }
    return await packExtensionSource(temp);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
};
