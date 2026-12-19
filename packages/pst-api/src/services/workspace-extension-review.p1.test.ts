import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startExtensionSourceReview } from "../features/extensions/review-extension-source";

test("local review candidates require the running workspace and a separate provider", async () => {
  const root = await mkdtemp(join(tmpdir(), "workspace-review-boundary-"));
  try {
    const workspace = join(root, "workspace");
    const outside = join(root, "outside");
    for (const path of [workspace, outside]) await mkdir(path);
    const link = join(workspace, "linked-extension");
    await symlink(outside, link, process.platform === "win32" ? "junction" : "dir");
    const source = { path: outside, ref: null, separateProviderId: "local-provider" };
    const begin = (path: string, trustedRoot?: string, separateProviderId = source.separateProviderId) =>
      startExtensionSourceReview(
        join(root, "home"),
        "project",
        "instance",
        "pstdio.harness-codex",
        { ...source, separateProviderId },
        { source: path },
        trustedRoot,
      );
    await expect(begin(workspace)).rejects.toThrow("pinned upstream release");
    await expect(begin(workspace, workspace, "")).rejects.toThrow("pinned upstream release");
    await expect(begin(outside, workspace)).rejects.toThrow("running workspace");
    await expect(begin(link, workspace)).rejects.toThrow("running workspace");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
