import { join } from "node:path";
import { OpenAPIHono } from "@hono/zod-openapi";
import { createDb, createEnvironmentDBService, createExtensionStorageDBService, createProjectsDBService } from "pst-db";
import { createSqliteEnvironmentAppService, createSqliteProjectsAppService, openSqliteDatabase } from "pst-db/sqlite";
import { createAccountRoutes } from "../../features/account/routes";
import type { RelayWorkbench } from "../relay/runtime";
import { createNativeAccount, nativeAccountFile } from "./native-account";

// Exercise the real account routes and durable local owners without booting unrelated
// agents, terminals or extension discovery. Packaged smoke covers full-host wiring.
type Options = { databasePath?: string; recoverTeamProjects?: boolean };
const legacyDatabase = async (root: string, { databasePath = join(root, "db") }: Options) => {
  const database = await createDb({ path: databasePath });
  return {
    file: nativeAccountFile(databasePath, join(root, "storage")),
    projects: createProjectsDBService(database.db),
    deps: {
      environmentService: createEnvironmentDBService(database.db),
      extensionStorageService: createExtensionStorageDBService(database.db),
    },
    close: database.close,
  };
};

const sqliteDatabase = async (root: string, _options: Options) => {
  const database = openSqliteDatabase({ home: join(root, "sqlite"), experimental: true });
  return {
    file: join(root, "native-account.json"),
    projects: createSqliteProjectsAppService(database.db),
    deps: { environmentService: createSqliteEnvironmentAppService(database.db), extensionStorageService: undefined },
    close: database.close,
  };
};

const accountFixture =
  <T extends Awaited<ReturnType<typeof legacyDatabase | typeof sqliteDatabase>>>(
    open: (root: string, options: Options) => Promise<T>,
  ) =>
  async (root: string, options: Options = {}) => {
    const database = await open(root, options);
    const { projects, deps, file } = database;
    const { recoverTeamProjects = false } = options;
    let synced: RelayWorkbench[] = [];
    const account = createNativeAccount({ file, projects, environment: deps.environmentService });
    // No relay runs here, so a synced project never finishes its first download, and a cloud project
    // missing on this device cannot be recovered.
    account.start(
      async (connections) => {
        synced = connections;
      },
      async () => ({ state: "first-download-incomplete", offlineReady: false }),
      async (connection, signal, created) => {
        if (!recoverTeamProjects || !connection.userId) return;
        signal.throwIfAborted();
        await account.recordCloudDiscovery(connection, "Team notebook");
        await projects.create({ id: connection.workbenchId, name: "Team notebook" });
        created();
      },
      undefined,
      undefined,
      deps.extensionStorageService?.cloudReturn,
    );
    await account.refresh();
    const app = new OpenAPIHono().route("/v1", createAccountRoutes(account));
    return {
      ...database,
      app,
      account,
      synced: () => synced,
      close: async () => {
        try {
          await account.close();
        } finally {
          await database.close();
        }
      },
    };
  };

export const createAccountHostFixture = accountFixture(legacyDatabase);
export const createSqliteAccountHostFixture = accountFixture(sqliteDatabase);
