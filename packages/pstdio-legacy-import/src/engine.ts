import { createRequire } from "node:module";
import { dirname, join } from "node:path";

export * from "@electric-sql/pglite";

export const legacyIcuArchivePath = () =>
  join(dirname(createRequire(import.meta.url).resolve("@electric-sql/pglite-icu-full")), "icu.76.tgz");
