import { openInstalledDatabase } from "./index";

export { openInstalledDatabase as openSqliteWorker };
export const createDb = ({ path }: { path: string }) =>
  openInstalledDatabase({
    path,
    onUnexpectedExit(error) {
      setTimeout(() => {
        throw error;
      });
    },
  });
