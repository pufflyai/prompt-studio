import { text } from "drizzle-orm/sqlite-core";

export const isoTimestamp = (name: string) => text(name);
