import { createHash } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { resolvePstdioHome } from "pstdio-paths";
import { resolveApiUrl } from "../api-url";
import { ensureApi } from "../ensure-api";

export const defaultRegistry = "https://base.prompt.studio/psx";
export const registryAddress = (value: string) => {
  const url = new URL(value);
  if (
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("Registry must use HTTPS without credentials, query or fragment.");
  return value.replace(/\/$/, "");
};
export const credentialFile = (registry: string, namespace: string) => {
  if (!/^[a-z][a-z0-9-]*$/.test(namespace)) throw new Error("Invalid publisher namespace");
  return join(
    resolvePstdioHome(),
    "credentials",
    "publishers",
    createHash("sha256").update(registryAddress(registry)).digest("hex"),
    `${namespace}.json`,
  );
};
export const savePublisherCredential = async (file: string, value: unknown) => {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
  await chmod(temporary, 0o600);
  await rename(temporary, file);
};
export const publisherCredential = async (registry: string, namespace: string, file?: string) => {
  if (process.env.PSX_PUBLISH_TOKEN) return process.env.PSX_PUBLISH_TOKEN;
  const saved = JSON.parse(await readFile(file ?? credentialFile(registry, namespace), "utf8"));
  if (saved.namespace !== namespace || typeof saved.token !== "string")
    throw new Error("Credential does not match the publisher");
  return saved.token as string;
};
export const publisherIdentity = async () => {
  await ensureApi(process.env.PSTDIO_API_URL);
  const response = await fetch(`${resolveApiUrl().replace(/\/$/, "")}/v1/account/publisher-identity`, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.PSTDIO_API_TOKEN ?? ""}` },
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Log in with pst login on a host supporting publisher identities.");
  const identity = await response.json();
  if (typeof identity.token !== "string") throw new Error("Invalid publisher identity response");
  return identity.token as string;
};
export const registryMutation = async (
  registry: string,
  path: string,
  token: string,
  method = "POST",
  body?: BodyInit,
  contentType?: string,
) => {
  const response = await fetch(`${registryAddress(registry)}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(contentType && { "content-type": contentType }) },
    body,
    redirect: "error",
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error(`Registry request failed (${response.status}): ${await response.text()}`);
  return response.json();
};
