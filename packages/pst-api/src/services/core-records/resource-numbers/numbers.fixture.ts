import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { openStore, Replica, type Save } from "pstdio-records";
import { createAppRecordsServices } from "../../records/service";
import { createNumberNotifications } from "./notifications";
import { resourceNumberPolicy } from "./ordered-policy";

export const numbersFixture = async (deviceId: string, offline = false) => {
  const renumbered: unknown[] = [];
  const notifications = createNumberNotifications();
  notifications.subscribe((_project, event) => renumbered.push(event));
  const home = await mkdtemp(join(tmpdir(), "core-numbers-"));
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const path = join(home, "records", "p", "project.db");
  if (offline) {
    const store = openStore({ path, schema: {} });
    store.commit({ meta: { joined: true, epoch: 1 } });
    await store.durable();
    store.close();
  }
  const create = () => createAppRecordsServices({ home, storageRoot: join(home, "bytes"), local, deviceId });
  let services = create();
  const owner = { projectId: "p", ownerId: "example.tasks" };
  await services.records.registerKinds({ ...owner, kinds: { task: { text: ["/body"] } } });
  const withReplica = async <T>(run: (replica: Replica) => T | Promise<T>) => {
    await services.records.close();
    const store = openStore({ path, schema: {}, prepareNotification: notifications.forProject("p") });
    const replica = new Replica({ store, device: deviceId, schema: store.schema, orderedPolicy: resourceNumberPolicy });
    try {
      return await run(replica);
    } finally {
      await store.durable();
      store.close();
      services = create();
    }
  };
  return {
    path,
    renumbered,
    owner,
    withReplica,
    get services() {
      return services;
    },
    async capture() {
      return withReplica(async (replica) => {
        let captured: { device: string; counter: number; saves: Save[] } | undefined;
        replica.orderer = {
          push(counter, saves) {
            captured = { device: deviceId, counter, saves };
          },
        };
        replica.online = true;
        replica.flush();
        await replica.store.durable();
        return captured!;
      });
    },
    async close() {
      try {
        await services.records.close();
      } finally {
        connection.close();
        await rm(home, { recursive: true, force: true });
      }
    },
  };
};
