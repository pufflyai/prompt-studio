import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { createSidecarLaunchArguments, desktopServeOptions } from "./desktop-serve";

test("the desktop launch has the same serve options without loading the CLI parser", () => {
  const instanceId = randomUUID();
  expect(desktopServeOptions(createSidecarLaunchArguments(instanceId))).toEqual({
    foreground: true,
    owner: "desktop",
    instanceId,
    host: "127.0.0.1",
    port: 0,
  });
});

test("other serve invocations still use strict CLI validation", () => {
  const launch = createSidecarLaunchArguments(randomUUID());
  expect(desktopServeOptions(["serve"])).toBeUndefined();
  expect(desktopServeOptions([...launch, "--help"])).toBeUndefined();
  expect(desktopServeOptions(launch.slice(0, -1))).toBeUndefined();
  for (const [index, value] of [
    "start",
    "--background",
    "--own",
    "persistent",
    "--id",
    "--help",
    "--hostname",
    "0.0.0.0",
    "--ports",
    "1234",
  ].entries()) {
    const changed = [...launch];
    changed[index] = value;
    expect(desktopServeOptions(changed)).toBeUndefined();
  }
});
