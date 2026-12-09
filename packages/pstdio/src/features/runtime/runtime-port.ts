import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** A preference, never ownership proof. The actual listening server and descriptor own authority. */
export const readPreferredRuntimePort = (descriptorPath: string) => {
  try {
    const port = Number(readFileSync(`${descriptorPath}.port`, "utf8"));
    return Number.isInteger(port) && port > 0 && port <= 65535 ? port : 0;
  } catch {
    return 0;
  }
};
export const rememberRuntimePort = (descriptorPath: string, origin: string) => {
  const path = `${descriptorPath}.port`;
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, new URL(origin).port, { mode: 0o600 });
  renameSync(temporary, path);
};
export const bindPreferredRuntimePort = <T>(preferred: number, bind: (port: number) => T) => {
  try {
    return bind(preferred);
  } catch (error) {
    if (!preferred || !["EADDRINUSE", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
    return bind(0);
  }
};
