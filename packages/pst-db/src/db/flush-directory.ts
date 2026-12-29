import { open } from "node:fs/promises";

export const flushDirectory = async (path: string) => {
  // Windows does not expose directory fsync through Node. Process-interruption recovery
  // uses the same rename protocol there; power-loss durability is not yet qualified.
  if (process.platform === "win32") return;
  const directory = await open(path, "r");
  try {
    await directory.sync();
  } finally {
    await directory.close();
  }
};
