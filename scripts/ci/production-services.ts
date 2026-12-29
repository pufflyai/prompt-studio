import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadReleaseImages } from "./load-release-images";
import { run } from "./service-image";

const { images, candidate } = await loadReleaseImages();
for (const image of Object.values(images)) {
  const version = run(["docker", "run", "--rm", image, "bun", "--version"]);
  if (`bun-${version}` !== candidate.toolchain)
    throw new Error("The published service runtime uses a different Bun toolchain");
}
await Bun.write("production-service-images.json", JSON.stringify(images, null, 2));
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `## Published service image IDs\n\n${JSON.stringify(images, null, 2)}\n`,
  );
const psx = Bun.spawn(
  ["bun", resolve(import.meta.dirname, "../../packages/e2e/src/packaged/registry-service.fixture.ts")],
  {
    env: { ...process.env, E2E_PSX_TEST_IMAGE: images.psx! },
    stdout: "inherit",
    stderr: "inherit",
  },
);
if ((await psx.exited) !== 0) throw new Error("The verified PSX image failed the registry smoke");

const result = Bun.spawn(
  [
    "bun",
    resolve(import.meta.dirname, "../../infra/relay/smoke-portable.ts"),
    "--prebuilt-images",
    "production-service-images.json",
  ],
  { stdout: "inherit", stderr: "inherit" },
);
process.exitCode = await result.exited;
