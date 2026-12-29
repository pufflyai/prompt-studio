import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { catalog, digest, imagePath, manifest, screenshot } from "./reviews";
import type { Evidence } from "./types";

// The standalone gallery embeds two JSON values. Never execute scripts from the input.
export const parseGallery = (html: string) => {
  const match = /^const data=(\[.*\]),images=(\{.*\});$/m.exec(html);
  if (!match) throw new Error("Expected the standalone visual review gallery.");
  const groups: unknown = JSON.parse(match[1]!);
  const assets = JSON.parse(match[2]!);
  if (!Array.isArray(groups) || !groups.length) throw new Error("No reviews found.");
  const files = new Map<string, string>();
  const rows: Evidence[] = groups.map(([title, number, description, source, items]) => ({
    pr: Number(number),
    title,
    description,
    source,
    images: items.map((item: string) => {
      const separator = item.indexOf("|");
      if (separator <= 0) throw new Error("Missing screenshot caption.");
      const key = item.slice(0, separator);
      const label = item.slice(separator + 1);
      const data = assets[key];
      if (typeof data !== "string") throw new Error(`Missing screenshot ${key}.`);
      const hash = digest(data);
      files.set(hash, screenshot(data, hash));
      return { label, hash };
    }),
  }));
  catalog(rows);
  return { rows, files };
};

if (import.meta.main) {
  const input = process.argv[2];
  if (!input) throw new Error("Pass the path to the standalone gallery HTML file.");
  const { rows, files } = parseGallery(await Bun.file(input).text());
  const storage = ".pstdio/extension-storage/pstdio.dev";
  const target = join(storage, manifest);
  await mkdir(dirname(target), { recursive: true });
  // Serialize replacement and cleanup so another import cannot lose an image.
  const lock = `${target}.import`;
  try {
    await mkdir(lock);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error(`Another import holds ${lock}. For interrupted imports, see recovery in the Dev README.`);
  }
  try {
    await writeFile(join(lock, "pid"), String(process.pid));
    const temp = join(lock, "next");
    // Only publish complete files. Leave the old manifest readable until every new screenshot exists.
    for (const [hash, data] of files) {
      await writeFile(temp, data);
      await rename(temp, join(storage, imagePath(hash)));
    }
    await writeFile(temp, JSON.stringify(rows));
    await rename(temp, target);
    for (const name of await readdir(dirname(target))) {
      const hash = /^([a-f0-9]{64})\.txt$/.exec(name)?.[1];
      if (hash && !files.has(hash)) await rm(join(storage, imagePath(hash)), { force: true });
    }
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
  console.log(`Imported ${rows.length} reviews and ${files.size} screenshots.`);
}
