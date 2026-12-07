import { expect } from "bun:test";
import { join } from "node:path";
import type { createClient } from "@pstdio/sdk/client";

const waitFor = async (condition: () => Promise<boolean> | boolean) => {
  while (!(await condition())) await Bun.sleep(25);
};

/** A local TLS identity for the peer: the host only accepts https account services. */
export const writeCertificate = (root: string) => {
  const key = join(root, "peer-key.pem");
  const cert = join(root, "peer-cert.pem");
  const subject = ["-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost"];
  const options = ["-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1"];
  expect(Bun.spawnSync(["openssl", "req", ...options, ...subject]).exitCode).toBe(0);
  return { key, cert };
};

/** Completes sign-in the way a browser does; the one-use code picks the peer account. */
export const signInDevice = async (
  device: { client: ReturnType<typeof createClient> },
  origin: string,
  code = "one-use",
) => {
  const login = await device.client.account.login(origin);
  const url = new URL(login.url);
  const callback = new URL(url.searchParams.get("callback")!);
  callback.searchParams.set("state", url.searchParams.get("state")!);
  callback.searchParams.set("code", code);
  expect((await fetch(callback)).status).toBe(200);
  await waitFor(async () => !!(await device.client.account.status()).login);
  return (await device.client.account.status()).login!.deviceId;
};
