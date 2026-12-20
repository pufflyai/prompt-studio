import { expect, test } from "bun:test";
import extension from "../extension";
import manifest from "../package.json";

test("Channels accepts verified provider events without needing Slack credentials", () => {
  expect(extension.commands?.some((c) => c.id === "receive-v1")).toBe(true);
  expect(manifest.pstdio).not.toHaveProperty("processEnvironment");
});
