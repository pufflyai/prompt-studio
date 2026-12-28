import { expect, test } from "bun:test";
import type { App } from "electron";
import { runWindowsInstallerEvent } from "./windows-installer";

for (const event of ["install", "updated"] as const) {
  test.skipIf(process.arch !== "x64")(
    `Squirrel ${event} requires a verified runtime before protocol registration`,
    async () => {
      let calls = 0;
      const app = {
        getVersion: () => "1.2.3",
        setAsDefaultProtocolClient: () => {
          calls++;
          throw new Error("Protocol registration should not run");
        },
      } as unknown as App;
      await expect(runWindowsInstallerEvent(event, "app.exe", "/missing", app)).rejects.toThrow("missing_sidecar");
      expect(calls).toBe(0);
    },
  );
}
