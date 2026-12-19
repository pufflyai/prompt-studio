import { expect, test } from "bun:test";
import { installExtensionPack } from "./install-extension-pack";

test("packs install shared members once and refuse cycles", async () => {
  const packs: Record<string, string[]> = {
    "alice.all": ["alice.code", "alice.planning"],
    "alice.code": ["bob.planner", "bob.terminal"],
    "alice.planning": ["bob.planner"],
  };
  const installed: string[] = [];
  const install = async (id: string) => {
    installed.push(id);
    return { id, extensionPack: packs[id] };
  };
  await installExtensionPack("alice.all", install);
  expect(installed.filter((id) => id === "bob.planner")).toHaveLength(1);
  packs["alice.planning"] = ["alice.all"];
  await expect(installExtensionPack("alice.all", install)).rejects.toThrow("cycle");
});

test("older Coding packs skip removed members without changing independent packs", async () => {
  const members = [
    "pstdio.reports",
    "alice.reports",
    "pstdio.planner",
    "pstdio.pstdio-artifacts",
    "pstdio.pstdio-skill-browser",
  ];
  const installed: string[] = [];
  const install = async (id: string) => {
    installed.push(id);
    return { id, extensionPack: id.endsWith(".code") ? members : undefined };
  };
  await installExtensionPack("pstdio.code", install);
  expect(installed).toEqual(["pstdio.code", "alice.reports", "pstdio.planner"]);
  installed.length = 0;
  await installExtensionPack("alice.code", install);
  expect(installed).toEqual(["alice.code", ...members]);
});
