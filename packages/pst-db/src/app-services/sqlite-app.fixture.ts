import { openSqliteDatabase } from "../db/connection.sqlite";

export const createDb = async ({ path = ":memory:" }: { path?: string } = {}) => {
  const connection = openSqliteDatabase({ home: path, experimental: true });
  return { ...connection, close: async () => connection.close() };
};
