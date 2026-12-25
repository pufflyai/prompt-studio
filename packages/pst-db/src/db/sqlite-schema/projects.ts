import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { isoTimestamp } from "./iso-timestamp";

export const projects = sqliteTable("projects", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  shorthand: text("shorthand").notNull(),
  default_agent_id: text("default_agent_id"),
  default_agent_model: text("default_agent_model"),
  startup_script: text("startup_script"),
  created_at: isoTimestamp("created_at").notNull(),
  updated_at: isoTimestamp("updated_at").notNull(),
  deleted_at: isoTimestamp("deleted_at"),
});
