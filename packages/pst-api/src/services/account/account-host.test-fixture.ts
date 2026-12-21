import { test } from "bun:test";
import { createAccountHostFixture, createSqliteAccountHostFixture } from "./native-host.fixture";

export type OpenAccountHost = typeof createAccountHostFixture | typeof createSqliteAccountHostFixture;

export const testAccountHost = (name: string, run: (open: OpenAccountHost) => Promise<void>) => {
  test(name, () => run(createAccountHostFixture));
  test(`SQLite – ${name}`, () => run(createSqliteAccountHostFixture));
};
