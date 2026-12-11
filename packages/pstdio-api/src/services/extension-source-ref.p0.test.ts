import { expect, test } from "bun:test";
import { resolveExtensionReleaseCommit } from "./extension-source-ref";

test("uses an explicit full commit without resolving a symbolic Git ref", async () => {
  const run = async () => {
    throw new Error("A full commit does not require resolution");
  };
  expect(await resolveExtensionReleaseCommit("https://example.com/tools", "D".repeat(40), "extensions/demo", run)).toBe(
    "d".repeat(40),
  );
});
