import { expect, test } from "bun:test";
import { StorageRevisionChangedError } from "pst-sync";
import { createFieldRoomRequests, type FieldRoom } from "./room-requests";

const source = { roomId: "editor", projectId: "project" };
const fixture = (verify: () => Promise<() => Promise<void>>, workspaceFile = false) => {
  const room = {
    owner: { workbenchId: source.projectId, extensionId: "notes" },
    queue: Promise.resolve(),
    controller: new AbortController(),
    projectionKey: "note",
    workspaceFile,
  } as FieldRoom;
  return createFieldRoomRequests({
    rooms: new Map([[source.roomId, room]]),
    track: (_project, action) => action(room.controller.signal),
    verifyRoom: verify,
  });
};
const stale = async () => {
  throw new StorageRevisionChangedError();
};

test("a stale artifact callback needs new authority and never replays the committed edit", async () => {
  const actions: string[] = [];
  const request = fixture(async () => {
    actions.push("verify");
    return actions.length === 1
      ? stale
      : async () => {
          actions.push("publish");
        };
  });
  await request(source, "write", async () => actions.push("commit"));
  expect(actions).toEqual(["verify", "commit", "verify", "publish"]);
});

test("a revoked source stops the projection retry", async () => {
  let checks = 0;
  const request = fixture(async () => {
    if (++checks > 1) throw new Error("source retired");
    return stale;
  });
  await expect(request(source, "write", async () => {})).rejects.toThrow("source retired");
});

for (const workspace of [true, false]) {
  test(`stale writes have a bounded retry count (workspace=${workspace})`, async () => {
    let checks = 0;
    const request = fixture(async () => {
      checks++;
      return stale;
    }, workspace);
    await expect(request(source, "write", async () => {})).rejects.toBeInstanceOf(StorageRevisionChangedError);
    expect(checks).toBe(workspace ? 1 : 2);
  });
}
