import { execFileSync } from "node:child_process";
import { appendFileSync, createWriteStream, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import type { IncomingMessage } from "node:http";
import { get } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";

// Temporary bootstrap for the Playwright image, which lacks unzip. See ADR 0026.
const { packageManager } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as {
  packageManager: string;
};
const version = packageManager.slice("bun@".length);
const url = `https://registry.npmjs.org/@oven/bun-linux-x64/-/bun-linux-x64-${version}.tgz`;
// Use a single HTTP/1.1 request to avoid the HTTP/2 stream reset seen in browser CI.
const response = await new Promise<IncomingMessage>((resolve, reject) => {
  get(url, resolve).on("error", reject);
});
if (response.statusCode !== 200) {
  response.destroy();
  throw new Error(`Bun ${version} download failed: HTTP ${response.statusCode}`);
}

const directory = mkdtempSync(join(tmpdir(), "pstdio-ci-bun-"));
const archive = join(directory, "bun.tgz");
try {
  await pipeline(response, createWriteStream(archive));
  execFileSync("tar", ["-xzf", archive, "-C", directory]);
} finally {
  rmSync(archive, { force: true });
}

const bin = join(directory, "package", "bin");
const installedVersion = execFileSync(join(bin, "bun"), ["--version"], { encoding: "utf8" }).trim();
if (installedVersion !== version) throw new Error(`Expected Bun ${version}, received ${installedVersion}`);
symlinkSync("bun", join(bin, "bunx"));
appendFileSync(process.env.GITHUB_PATH!, `${bin}\n`);
console.log(`Installed Bun ${installedVersion} from its registry archive`);
