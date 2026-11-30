import { describe, expect, test } from "bun:test";
import { expectRejection } from "../../test-utils/expect-rejection";
import { admitChangeResource } from "./change-resource";

const projectId = "project-cloud";
const thisDevice = { ownerId: "account", id: "device-here", name: "This Mac" };
const otherDevice = { ownerId: "account", id: "device-other", name: "Other Mac" };
const localSession = { id: "session-local", project_id: projectId };
const local = { type: "session", id: localSession.id, extensionId: "pstdio", projectId };

// Cloud capture publishes a pointer for every session, local ones included, naming the device that owns it.
// The pointers outlive sign-out, and personal history hides every record while signed out.
const dependencies = (input: {
  local?: { id: string; project_id: string };
  pointer?: typeof thisDevice;
  remote?: { device: typeof thisDevice };
}) =>
  ({
    environmentService: { get: async () => ({ environmentId: thisDevice.id }) },
    sessionService: { get: async (id: string) => (input.local?.id === id ? input.local : null) },
    personalHistoryService: {
      reference: async () => (input.pointer ? { type: "session", id: "session", device: input.pointer } : null),
      getSession: async () => input.remote ?? null,
    },
  }) as never;

describe("admitChangeResource", () => {
  test("reads a local session even when Cloud published a pointer to it from this device", async () => {
    const deps = dependencies({ local: localSession, pointer: thisDevice });

    expect(await admitChangeResource(deps, projectId, { type: "session", id: localSession.id }, "pstdio")).toEqual(
      local,
    );
  });

  test("reads a local session from a shared link that names this device", async () => {
    const deps = dependencies({ local: localSession, pointer: thisDevice });

    const ref = await admitChangeResource(
      deps,
      projectId,
      { type: "session", id: localSession.id, device: thisDevice },
      "pstdio",
    );

    expect(ref).toEqual(local);
  });

  test("keeps a local session readable when a shared pointer names another device", async () => {
    const deps = dependencies({ local: localSession, pointer: otherDevice });

    expect(await admitChangeResource(deps, projectId, { type: "session", id: localSession.id }, "pstdio")).toEqual(
      local,
    );
  });

  test("routes a session stored only on another device to that device", async () => {
    const deps = dependencies({ pointer: otherDevice, remote: { device: otherDevice } });

    const ref = await admitChangeResource(deps, projectId, { type: "session", id: "session-remote" }, "pstdio");

    expect(ref).toMatchObject({ device: otherDevice });
  });

  test("skips a deleted session whose shared pointer was left behind", async () => {
    const deps = dependencies({ pointer: thisDevice });

    expect(
      await admitChangeResource(deps, projectId, { type: "session", id: localSession.id }, "pstdio"),
    ).toBeUndefined();
  });

  test("rejects another device's hint on a local ID that personal history cannot confirm", async () => {
    const deps = dependencies({ local: localSession, pointer: thisDevice });

    await expectRejection(
      admitChangeResource(deps, projectId, { type: "session", id: localSession.id, device: otherDevice }, "pstdio"),
    ).toThrow("Resource device is unavailable.");
  });
});
