import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";

import type { NativeTextTarget } from "pst-api-contracts";
import { owners } from "./owners";

export const documents = sqliteTable(
  "documents",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    owner_id: integer("owner_id")
      .notNull()
      .references(() => owners.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    kind: text("kind").$type<"shared" | "room" | "local">().notNull(),
    revision: integer("revision").notNull().default(0),
    folded_revision: integer("folded_revision").notNull().default(0),
    // This immutable descriptor reaches the folded snapshot and its bounded update tail.
    state_sha256: text("state_sha256").notNull(),
    state_bytes: integer("state_bytes").notNull(),
    target: text("target", { mode: "json" }).$type<NativeTextTarget>(),
    room_of: integer("room_of"),
  },
  (table) => [
    uniqueIndex("documents_owner_key").on(table.owner_id, table.key),
    unique("documents_owner_id").on(table.owner_id, table.id),
    index("documents_room_parent").on(table.owner_id, table.room_of).where(sql`${table.room_of} IS NOT NULL`),
    foreignKey({ columns: [table.owner_id, table.room_of], foreignColumns: [table.owner_id, table.id] }).onDelete(
      "cascade",
    ),
    index("documents_rooms").on(table.owner_id, table.id).where(sql`${table.kind}='room'`),
    check("documents_kind", sql`${table.kind} IN ('shared','room','local')`),
    check("documents_room_source", sql`(${table.kind}='room') = (${table.room_of} IS NOT NULL)`),
  ],
);
