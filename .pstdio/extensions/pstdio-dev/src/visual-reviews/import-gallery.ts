import { publish } from "./publish";
import { catalog, digest, screenshot } from "./reviews";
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
  await publish(storage, files, async () => rows);
  console.log(`Imported ${rows.length} reviews and ${files.size} screenshots.`);
}
