import { isLoopbackExtensionConnectionHost, readExtensionConnectionOrigin } from "pstdio-api-contracts/extension-host";
import type {
  DeclaredExtensionConnection,
  ExtensionConnectionRequest,
  HttpExtensionConnection,
  JsonValue,
} from "pstdio-api-contracts/extension-kernel";

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 120_000;
const MAX_REQUEST_BYTES = 1024 * 1024;
const AUTHORITY_HEADERS = ["host", "forwarded", "x-forwarded-host", "x-original-host"];
export const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

const pathAllowed = (pathname: string, prefixes: readonly string[]) =>
  prefixes.some(
    (prefix) =>
      prefix.startsWith("/") &&
      !prefix.startsWith("//") &&
      (pathname === prefix || pathname.startsWith(`${prefix.replace(/\/$/, "")}/`)),
  );

const connectionUrl = (baseUrl: string, path: string) => {
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new Error("Connection request path must be relative to the configured origin.");
  }
  const base = new URL(baseUrl);
  const url = new URL(path, base);
  if (url.origin !== base.origin) throw new Error("Connection request cannot change origin.");
  return url;
};

export const responseHeaders = (headers: Headers, secretHeader: string, secret: string | readonly string[]) => {
  const secrets = typeof secret === "string" ? [secret] : secret;
  const result: Record<string, string> = {};
  for (const [key, value] of headers) {
    if (key === "authorization" || key === "set-cookie" || key === secretHeader.toLowerCase()) continue;
    if (secrets.some((token) => value.includes(token)))
      throw new Error("Connection response reflected the configured credential.");
    result[key] = value;
  }
  return result;
};

const concatBytes = (chunks: Uint8Array[], size: number) => {
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
};

export const containsBytes = (input: Uint8Array, candidate: Uint8Array) => {
  if (candidate.byteLength === 0 || candidate.byteLength > input.byteLength) return false;
  const inputBuffer = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const candidateBuffer = Buffer.from(candidate.buffer, candidate.byteOffset, candidate.byteLength);
  return inputBuffer.indexOf(candidateBuffer) >= 0;
};

const JSON_ESCAPES: Record<string, string> = {
  '"': '"',
  "\\": "\\",
  "/": "/",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
};

const decodeJsonEscapes = (value: string) =>
  value.replace(/\\(?:["\\/bfnrt]|u[\da-fA-F]{4})/g, (sequence) => {
    if (sequence[1] === "u") return String.fromCharCode(Number.parseInt(sequence.slice(2), 16));
    return JSON_ESCAPES[sequence[1]] ?? sequence;
  });

const containsJsonEncodedSecret = (input: Uint8Array, secret: string) =>
  secret.length > 0 && decodeJsonEscapes(new TextDecoder().decode(input)).includes(secret);

export class ResponseBodyLimitError extends Error {}

export const readBoundedBody = async (body: ReadableStream<Uint8Array> | null) => {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      total += chunk.value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new ResponseBodyLimitError("Connection response body is too large.");
      }
      chunks.push(chunk.value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  }
  return concatBytes(chunks, total);
};

export const readSafeStream = async function* (
  body: ReadableStream<Uint8Array> | null,
  secret: string | readonly string[],
  state: { total: number },
): AsyncIterable<Uint8Array> {
  const reader = body?.getReader();
  if (!reader) return;
  const secrets = (typeof secret === "string" ? [secret] : secret).map((value) => ({
    value,
    bytes: new TextEncoder().encode(value),
  }));
  const protectedBytes = Math.max(...secrets.map(({ bytes, value }) => Math.max(bytes.byteLength, value.length * 6)));
  let pending = new Uint8Array();
  let completed = false;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      state.total += chunk.value.byteLength;
      if (state.total > MAX_RESPONSE_BYTES) throw new Error("Connection response body is too large.");
      const combined = concatBytes([pending, chunk.value], pending.byteLength + chunk.value.byteLength);
      if (
        secrets.some(({ value, bytes }) => containsBytes(combined, bytes) || containsJsonEncodedSecret(combined, value))
      ) {
        throw new Error("Connection response reflected the configured credential.");
      }
      const safeLength = Math.max(0, combined.byteLength - protectedBytes + 1);
      if (safeLength > 0) yield combined.subarray(0, safeLength);
      pending = combined.slice(safeLength);
    }
    if (pending.byteLength > 0) yield pending;
    completed = true;
  } finally {
    if (!completed) await reader.cancel().catch(() => undefined);
  }
};

export const parseResponseBody = (bytes: Uint8Array, contentType: string | null): JsonValue => {
  if (bytes.byteLength === 0) return null;
  const text = new TextDecoder().decode(bytes);
  if (contentType?.toLowerCase().includes("application/json")) return JSON.parse(text) as JsonValue;
  return text;
};

export const containsSecretText = (text: string, secrets: readonly string[]) =>
  secrets.some((secret) => text.includes(secret) || text.includes(JSON.stringify(secret).slice(1, -1)));

export const readProtectedResponse = async (response: Response, secretHeader: string, secrets: readonly string[]) => {
  const declaredLength = Number(response.headers.get("content-length"));
  let headers: Record<string, string>;
  try {
    if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES)
      throw new Error("Connection response body is too large.");
    headers = responseHeaders(response.headers, secretHeader, secrets);
  } catch (error) {
    await response.body?.cancel();
    throw error;
  }
  const bytes = await readBoundedBody(response.body);
  if (secrets.some((secret) => containsBytes(bytes, new TextEncoder().encode(secret))))
    throw new Error("Connection response reflected the configured credential.");
  let body: JsonValue;
  try {
    body = parseResponseBody(bytes, response.headers.get("content-type"));
  } catch {
    throw new Error("Connection returned invalid JSON.");
  }
  if (containsSecretText(typeof body === "string" ? body : JSON.stringify(body), secrets))
    throw new Error("Connection response reflected the configured credential.");
  return { headers, body, responseBytes: bytes.byteLength };
};

export const timeoutSignal = (timeoutMs: number | undefined, signal: AbortSignal | undefined) => {
  const timeout = AbortSignal.timeout(Math.min(Math.max(timeoutMs ?? DEFAULT_TIMEOUT_MS, 1), MAX_TIMEOUT_MS));
  return signal ? AbortSignal.any([timeout, signal]) : timeout;
};

export const validateBaseUrl = (value: string) => {
  const url = new URL(value);
  if (url.username || url.password) throw new Error("Connection URL must not contain credentials.");
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopbackExtensionConnectionHost(url.hostname))) {
    throw new Error("Connection URL must use HTTPS outside loopback development.");
  }
  url.hash = "";
  url.search = "";
  return url.toString();
};

export class ConnectionInputError extends Error {}

export const validateSharedOrigin = (value: string) => {
  const origin = readExtensionConnectionOrigin(value);
  if (origin) return origin;
  throw new ConnectionInputError("Use an HTTPS or loopback HTTP server origin without a path, query, or fragment.");
};

export const fixedConnectionOrigin = (contribution: DeclaredExtensionConnection) => {
  if (!("baseUrl" in contribution) || contribution.baseUrl === undefined) return undefined;
  if (contribution.auth.type === "header" && AUTHORITY_HEADERS.includes(contribution.auth.headerName.toLowerCase())) {
    throw new ConnectionInputError("The fixed endpoint reserves the configured credential header for routing.");
  }
  return validateSharedOrigin(contribution.baseUrl);
};

export const configurationEndpoint = (url: string, fixedOrigin?: string) => {
  const baseUrl = validateBaseUrl(url);
  const origin = new URL(baseUrl).origin;
  if (fixedOrigin === undefined) return { baseUrl, origin };
  if (origin !== fixedOrigin)
    throw new ConnectionInputError("This connection uses the endpoint declared by the extension.");
  return { baseUrl: new URL(fixedOrigin).href, origin };
};

export const matchesConnectionOrigin = (contribution: DeclaredExtensionConnection, baseUrl: string) => {
  try {
    const fixed = fixedConnectionOrigin(contribution);
    return fixed === undefined || new URL(baseUrl).origin === fixed;
  } catch {
    return false;
  }
};

export const resolveRequestUrl = (
  contribution: HttpExtensionConnection,
  baseUrl: string,
  request: ExtensionConnectionRequest,
) => {
  if (!contribution.allowedMethods.includes(request.method)) {
    throw new Error(`Connection method ${request.method} is not allowed.`);
  }
  const url = connectionUrl(baseUrl, request.path);
  if (!pathAllowed(url.pathname, contribution.allowedPathPrefixes)) {
    throw new Error(`Connection path ${url.pathname} is not allowed.`);
  }
  return url;
};

export const authenticatedHeaders = (
  contribution: HttpExtensionConnection,
  request: ExtensionConnectionRequest,
  secret: string,
) => {
  const secretHeader = contribution.auth.type === "header" ? contribution.auth.headerName : "authorization";
  const headers = new Headers(request.headers);
  if ("baseUrl" in contribution && contribution.baseUrl !== undefined) {
    fixedConnectionOrigin(contribution);
  }
  if (contribution.auth.type === "oauth" || ("baseUrl" in contribution && contribution.baseUrl !== undefined)) {
    // The URL supplies the request authority. Headers must not override it.
    for (const header of AUTHORITY_HEADERS) headers.delete(header);
  }
  headers.delete("authorization");
  headers.delete(secretHeader);
  const prefix = contribution.auth.type === "header" ? contribution.auth.valuePrefix : undefined;
  const token = prefix && secret.startsWith(prefix) ? secret.slice(prefix.length) : secret;
  try {
    headers.set(secretHeader, contribution.auth.type === "header" ? `${prefix ?? ""}${token}` : `Bearer ${secret}`);
  } catch {
    throw new ConnectionInputError("The connection credential cannot be sent in the configured header.");
  }
  const credentialValue = headers.get(secretHeader);
  const normalizedToken = contribution.auth.type === "header" ? token.trim() : secret.trim();
  const credentialValues = [credentialValue, token, normalizedToken].filter((value): value is string => Boolean(value));
  return { headers, secretHeader, credentialValues };
};

export const serializeRequestBody = (request: ExtensionConnectionRequest, headers: Headers) => {
  if (request.body === undefined) return undefined;
  const body = JSON.stringify(request.body);
  if (new TextEncoder().encode(body).byteLength > MAX_REQUEST_BYTES) {
    throw new Error("Connection request body is too large.");
  }
  if (!headers.has("content-type")) headers.set("content-type", "application/json");
  return body;
};
