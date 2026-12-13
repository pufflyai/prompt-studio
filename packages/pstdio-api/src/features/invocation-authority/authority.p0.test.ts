import { expect, test } from "bun:test";
import { createInvocationAuthority } from "./authority";

test("task credentials bind an exact host-owned subject and expire with its request", async () => {
  let now = 100;
  let active = true;
  let suspended = false;
  const authority = createInvocationAuthority("device", () => now);
  const subject = {
    kind: "session-request" as const,
    deviceId: "device",
    sessionId: "session",
    requestId: "session:1",
  };
  const lease = authority.issue(
    "project",
    subject,
    () => active,
    () => suspended,
  );
  expect(await authority.verify(lease.token, "project")).toMatchObject({ version: 1, subject });
  expect(await authority.verify(lease.token, "unrelated-project")).toBeNull();
  expect(await authority.verify("forged-token", "project")).toBeNull();
  suspended = true;
  expect(await authority.verify(lease.token, "project")).toBeNull();
  suspended = false;
  expect(await authority.verify(lease.token, "project")).toMatchObject({ subject });
  active = false;
  expect(await authority.verify(lease.token, "project")).toBeNull();
  active = true;
  expect(await authority.verify(lease.token, "project")).toBeNull();
  const later = authority.issue("project", subject, () => active);
  now += 24 * 60 * 60 * 1000;
  expect(await authority.verify(later.token, "project")).toBeNull();
});

test("revoking a run removes its credential and new runs never reuse one", async () => {
  const authority = createInvocationAuthority("device");
  const subject = {
    kind: "session-request" as const,
    deviceId: "device",
    sessionId: "session",
    requestId: "session:1",
  };
  const first = authority.issue("project", subject, () => true);
  first.revoke();
  const next = authority.issue("project", { ...subject, requestId: "session:2" }, () => true);
  expect(next.token).not.toBe(first.token);
  expect(await authority.verify(first.token, "project")).toBeNull();
  expect(await authority.verify(next.token, "project")).toMatchObject({ subject: { requestId: "session:2" } });
});
