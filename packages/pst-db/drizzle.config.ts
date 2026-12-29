import { defineConfig } from "drizzle-kit";
import { resolveDbPath } from "./src/db/paths";

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/sqlite/tables.ts",
  dbCredentials: { url: resolveDbPath() },
});
