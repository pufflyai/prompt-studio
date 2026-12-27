import { expect, test } from "bun:test";
import { nativeParticipantLabel, openParticipantView, participantIdentity } from "./participant-identity";

test("two views keep the same private alias without disclosing email or the device name", () => {
  const login = { accountId: "account", deviceId: "device", email: "personal@example.test", name: "host-name" };
  const participant = participantIdentity(login.accountId, login.deviceId, { kind: "human" });
  const a = openParticipantView(participant),
    b = openParticipantView(participant);
  expect(a.viewId).not.toBe(b.viewId);
  expect(a.personId).toBe(b.personId);
  expect(nativeParticipantLabel(login)).toEqual({ label: participant.displayName, deviceName: "Device" });
  expect(JSON.stringify(a)).not.toContain(login.email);
});
