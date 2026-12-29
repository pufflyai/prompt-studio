import { defineConfig } from "drizzle-kit";

// Only the historical journal generator uses this configuration. Never
// default a PostgreSQL tool to the active SQLite file.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schemas.pg.ts",
  out: "./drizzle",
});
