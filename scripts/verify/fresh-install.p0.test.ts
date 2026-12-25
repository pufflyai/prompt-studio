import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { approvedReleases, freshInstallArgs } from "./fresh-install";

const approval = {
  approvedBy: "maintainer",
  approvedAt: "2026-01-01T00:00:00Z",
  reason: "Fix an upstream crash",
  packages: { "extensions/example": ["@fixture/example@1.1.0"] },
};
const start = Date.parse(approval.approvedAt);

test("Windows consumer paths match approvals stored with forward slashes", () => {
  expect(approvedReleases("extensions\\example", [approval], start)).toEqual(approval.packages["extensions/example"]);
});

test("only the approved consumer and exact release can install during the 24-hour window", async () => {
  const root = mkdtempSync(join(tmpdir(), "fresh-age-"));
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, registry) {
      const name = decodeURIComponent(new URL(request.url).pathname.slice(1));
      const versions = ["1.1.0", "1.1.1"];
      return Response.json({
        name,
        "dist-tags": { latest: "1.1.1" },
        versions: Object.fromEntries(
          versions.map((version) => [version, { name, version, dist: { tarball: `${registry.url}${version}.tgz` } }]),
        ),
        time: Object.fromEntries(versions.map((version) => [version, new Date(Date.now() - 60000).toISOString()])),
      });
    },
  });
  try {
    mkdirSync(join(root, ".changeset"));
    writeFileSync(join(root, ".changeset/config.json"), JSON.stringify({ fixed: [["@pstdio/example"]] }));
    const install = async (
      version: string,
      now = start,
      consumer = "extensions/example",
      name = "@fixture/example",
    ) => {
      const directory = mkdtempSync(join(root, "case-"));
      writeFileSync(join(directory, "package.json"), JSON.stringify({ dependencies: { [name]: version } }));
      const args = freshInstallArgs(root, directory, consumer, [approval], now);
      const child = Bun.spawn([process.execPath, ...args, "--lockfile-only", "--cache-dir", join(directory, "cache")], {
        cwd: directory,
        env: { ...process.env, BUN_CONFIG_REGISTRY: String(server.url) },
        stdout: "ignore",
        stderr: "pipe",
      });
      const stderr = await new Response(child.stderr).text();
      if (await child.exited) expect(stderr).toContain("minimum-release-age");
      return child.exitCode;
    };
    expect(await install("1.1.0")).toBe(0);
    expect(await install("1.1.0", start, "extensions\\example")).toBe(0);
    expect(await install("1.1.1", start, "extensions\\example")).not.toBe(0);
    expect(await install("1.1.0", start, "extensions\\other")).not.toBe(0);
    expect(await install("1.1.0", start + 86400000, "extensions\\example")).not.toBe(0);
    expect(await install("1.1.1")).not.toBe(0);
    expect(await install("1.1.0", start, "extensions/other")).not.toBe(0);
    expect(await install("1.1.0", start - 1)).not.toBe(0);
    expect(await install("1.1.0", start + 86400000)).not.toBe(0);
    expect(await install("1.1.1", start, "extensions/other", "@pstdio/example")).toBe(0);
  } finally {
    server.stop(true);
    rmSync(root, { recursive: true, force: true });
  }
});

test("approval records need a maintainer, a justification, a UTC timestamp and exact versions", () => {
  for (const invalid of [{ approvedBy: " " }, { reason: "" }, { approvedAt: "not a time" }]) {
    expect(() => approvedReleases("extensions/example", [{ ...approval, ...invalid }], start)).toThrow("maintainer");
  }
  for (const entry of ["@fixture/example", "example@latest", "example@^1.1.0", "example@*"]) {
    expect(() =>
      approvedReleases("extensions/example", [{ ...approval, packages: { "extensions/example": [entry] } }], start),
    ).toThrow("exact");
  }
});
