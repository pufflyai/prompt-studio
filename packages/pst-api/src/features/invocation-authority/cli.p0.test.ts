import { expect, test } from "bun:test";
import { connect } from "node:net";
import { invocationSocket } from "pst-paths";
import { createInvocationAuthority } from "./authority";

const read = () =>
  new Promise<string>((resolve, reject) => {
    const client = connect(invocationSocket(process.pid));
    let text = "";
    client.on("data", (chunk) => {
      text += chunk;
    });
    client.on("end", () => resolve(text));
    client.on("error", reject);
  });

test.skipIf(process.platform === "win32")(
  "the host verifies its CLI peer against a live provider request before issuing a single-use proof",
  async () => {
    const authority = createInvocationAuthority("device");
    const subject = { kind: "session-request" as const, sessionId: "s", requestId: "s:1", deviceId: "device" };
    let suspended = false;
    const lease = authority.issue(
      "project",
      subject,
      () => true,
      () => suspended,
    );
    let accepts = false;
    try {
      await lease.bindCli!(process.ppid, async (pids) => accepts && pids.includes(process.pid));
      expect(await read()).toBe("");
      accepts = true;
      const proof = await read();
      expect(proof).toBeTruthy();
      expect(proof).not.toBe(lease.token);
      expect(await authority.verify(proof, "project")).toMatchObject({ subject });
      expect(await authority.verify(proof, "project")).toBeNull();
      expect(await authority.verify(await read(), "other")).toBeNull();
      suspended = true;
      expect(await read()).toBe("");
      suspended = false;
      const interrupted = await read();
      lease.interruptCalls();
      expect(await authority.verify(interrupted, "project")).toBeNull();
      const other = authority.issue("project", { ...subject, requestId: "s:2" }, () => true);
      try {
        await other.bindCli!(process.ppid, async () => true);
        expect(await read()).toBe("");
      } finally {
        other.revoke();
      }
      const stale = await read();
      expect(stale).toBeTruthy();
      lease.revoke();
      expect(await authority.verify(stale, "project")).toBeNull();
    } finally {
      lease.revoke();
    }
  },
);

test.skipIf(process.platform === "win32")(
  "a sibling finishing during shell verification leaves the active request usable",
  async () => {
    const authority = createInvocationAuthority("device");
    const request = (id: string) =>
      authority.issue(
        "project",
        { kind: "session-request", sessionId: id, requestId: `${id}:1`, deviceId: "device" },
        () => true,
      );
    const a = request("a");
    const b = request("b");
    const started = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    try {
      await a.bindCli!(process.ppid, async () => {
        started.resolve();
        await resume.promise;
        return true;
      });
      await b.bindCli!(process.ppid, async () => new Promise<boolean>(() => {}));
      const proof = read();
      await started.promise;
      b.revoke();
      resume.resolve();
      expect(await authority.verify(await proof, "project")).toMatchObject({ subject: { sessionId: "a" } });
    } finally {
      resume.resolve();
      a.revoke();
      b.revoke();
    }
  },
);
