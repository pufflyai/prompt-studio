import { join } from "node:path";

// Electron profiles, project folders and fixture sources must stay outside the
// database home. On first use SQLite refuses to adopt a populated directory.
export const sqliteWorkloadHome = (root: string) => join(root, "sqlite-home");

export const sqliteWorkloadEnvironment = (root: string) => {
  const home = sqliteWorkloadHome(root);
  return {
    PSTDIO_HOME: home,
    PSTDIO_DB_PATH: join(home, "pstdio.db"),
    PSTDIO_STORAGE_PATH: join(home, "storage"),
    PSTDIO_ACCOUNT_FILE: join(home, "native-account.json"),
  };
};
