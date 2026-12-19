import { readFileSync } from "node:fs";
import journal from "../../drizzle/meta/_journal.json" with { type: "file" };
// Read the release's migration target without opening a potentially damaged database.
export const bundledSchemaVersion = (): string => JSON.parse(readFileSync(String(journal), "utf8")).entries.at(-1).tag;
