import { integer, text } from "drizzle-orm/sqlite-core";

export type JsonObject = Record<string, unknown>;
export const jsonText = (name: string) => text(name, { mode: "json" });
export const boolean = (name: string) => integer(name, { mode: "boolean" });
