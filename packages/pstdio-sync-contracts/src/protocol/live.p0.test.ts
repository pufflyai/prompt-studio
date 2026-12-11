import { expect, test } from "bun:test";
import {
  live3ServerMessageSchema,
  liveClientMessageSchema,
  liveProtocolVersion,
  liveServerMessageSchema,
} from "./live";

const notice = {
  type: "changed",
  spaceOwner: null,
  documentId: "document_0123456789",
  lastSequence: 1,
  stateId: null,
} as const;
const update = {
  sequence: 1,
  updateId: "update_0123456789",
  deviceId: "device",
  payload: "AA==",
  createdAt: new Date().toISOString(),
};

test("live 2 remains the strict default while live 3 accepts an optional committed update", () => {
  expect(liveProtocolVersion).toBe(2);
  expect(liveServerMessageSchema.parse(notice)).toEqual(notice);
  expect(liveServerMessageSchema.safeParse({ ...notice, update }).success).toBe(false);
  expect(live3ServerMessageSchema.parse({ ...notice, update })).toEqual({ ...notice, update });
  expect(live3ServerMessageSchema.parse(notice)).toEqual(notice);
  expect(live3ServerMessageSchema.safeParse({ ...notice, type: "discovered", update }).success).toBe(false);
  expect(liveClientMessageSchema.safeParse({ ...notice, update }).success).toBe(false);
});
