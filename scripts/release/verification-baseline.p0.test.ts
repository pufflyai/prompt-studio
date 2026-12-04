import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { selectVerificationBaseline } from "./select-verification-baseline";

const root = resolve(import.meta.dir, "../..");
const workflow = readFileSync(resolve(root, ".github/workflows/release-packages.yml"), "utf8");
const assignment = workflow.match(/^\s*(PREVIOUS_TAG=.+)$/m)![1]!;

const baseline = (version: string, releases: Array<{ tagName: string }>) => {
  // Exercise the verification step's actual selector with a fixed GitHub release response.
  const result = Bun.spawnSync(
    [
      "bash",
      "-euo",
      "pipefail",
      "-c",
      `gh() { if [ "$2" = view ]; then echo "$LATEST_TAG"; else cat <<< "$RELEASES"; fi; }\n${assignment}\nprintf '%s' "$PREVIOUS_TAG"`,
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        VERSION: version,
        RELEASES: JSON.stringify(releases),
        LATEST_TAG: releases[0]?.tagName ?? "",
      },
    },
  );
  if (result.exitCode !== 0) throw new Error(result.stderr.toString());
  return result.stdout.toString();
};

test("verification upgrades an extension-only candidate from an older published host", () => {
  expect(baseline("0.50.1", [{ tagName: "pstdio@0.50.1" }, { tagName: "pstdio@0.50.0" }])).toBe("pstdio@0.50.0");
});

test("verification uses the latest published host when the candidate advances it", () => {
  expect(baseline("0.50.2", [{ tagName: "pstdio@0.50.1" }, { tagName: "pstdio@0.50.0" }])).toBe("pstdio@0.50.1");
});

test("verification selects the highest older stable host regardless of release publication order", () => {
  expect(
    selectVerificationBaseline("0.50.1", [
      { tagName: "pstdio@0.49.9" },
      { tagName: "pstdio@0.51.0" },
      { tagName: "pstdio@0.50.1-nightly.20261203100504" },
      { tagName: "another-package@0.50.0" },
      { tagName: "pstdio@0.50.0" },
    ]),
  ).toBe("pstdio@0.50.0");
});

test("verification fails closed when no older published stable host exists", () => {
  expect(() => selectVerificationBaseline("0.50.1", [{ tagName: "pstdio@0.50.1" }])).toThrow("older than 0.50.1");
  expect(() => selectVerificationBaseline("0.50.1", [])).toThrow("older than 0.50.1");
  expect(() => selectVerificationBaseline("invalid", [])).toThrow("Invalid stable candidate version");
});
