import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { resolvePstdioHome, withFileMutationLock } from "pstdio-paths";

/** This read-only asset key survives a runtime restart; browser/bridge credentials do not use it. */
export const readWebviewSigningKey = (path = join(resolvePstdioHome(), "webview-assets.key")) => {
  mkdirSync(dirname(path), { recursive: true });
  return withFileMutationLock(path, () => {
    try {
      const key = readFileSync(path);
      if (key.length !== 32) throw new Error("Invalid webview asset signing key");
      return key;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const key = randomBytes(32);
      writeFileSync(path, key, { flag: "wx", mode: 0o600 });
      return key;
    }
  });
};
