import { test } from "bun:test";
import { createDb, createExtensionConnectionsDBService, createProjectsDBService } from "pst-db";
import { createSqliteExtensionConnectionsAppService, createSqliteProjectsAppService } from "pst-db/sqlite";
import { createSqliteRecordsFixture } from "../../test-utils/sqlite-records.fixture";

export const openLegacyConnections = async () => {
  const store = await createDb({ path: ":memory:" });
  return {
    ...store,
    projects: createProjectsDBService(store.db),
    connectionsDB: createExtensionConnectionsDBService(store.db),
  };
};

const openSqliteConnections = async () => {
  const state = createSqliteRecordsFixture();
  return {
    state,
    projects: createSqliteProjectsAppService(state.connection.db),
    connectionsDB: createSqliteExtensionConnectionsAppService(state.connection.db, state.core.preferences),
    close: state.close,
  };
};

export type OpenConnections = typeof openLegacyConnections | typeof openSqliteConnections;

export const testConnectionStore = (name: string, run: (open: OpenConnections) => Promise<void>) => {
  test(name, () => run(openLegacyConnections));
  test(`SQLite – ${name}`, () => run(openSqliteConnections));
};
