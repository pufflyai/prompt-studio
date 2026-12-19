import { open, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";

export const writeDurableRecord = async (path: string, value: string) => {
  const temporary = `${path}.pending`;
  await rm(temporary, { force: true });
  try {
    const file = await open(temporary, "wx", 0o600);
    try {
      await file.writeFile(value);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, path);
    const committed = await open(
      process.platform === "win32" ? path : dirname(path),
      process.platform === "win32" ? "r+" : "r",
    );
    try {
      await committed.sync();
    } finally {
      await committed.close();
    }
  } finally {
    await rm(temporary, { force: true });
  }
};
