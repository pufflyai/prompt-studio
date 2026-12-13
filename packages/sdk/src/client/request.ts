export type ClientOptions = {
  baseUrl?: string;
  token?: string;
  /** Exact task credential supplied by a supporting host. Never derives from session IDs. */
  invocationToken?: string;
  fetch?: typeof fetch;
};

export class PstdioApiError extends Error {
  status: number;
  constructor(
    message: string,
    status: number,
    readonly code?: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "PstdioApiError";
    this.status = status;
  }
}

export class PstdioConnectionError extends Error {
  constructor(cause: unknown) {
    super("Could not connect to the backend.", { cause });
    this.name = "PstdioConnectionError";
  }
}

export type RequestOptions = {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  headers?: HeadersInit;
  cache?: RequestCache;
  response?: "stream" | "bytes";
};

export type RequestFn = <T>(path: string, options?: RequestOptions) => Promise<T>;

type ZodIssue = { path?: unknown; message?: unknown };

const formatZodIssues = (issues: ZodIssue[]) =>
  issues
    .map((issue) => {
      const path = Array.isArray(issue.path) ? issue.path.filter((part) => part !== "").join(".") : "";
      const message = typeof issue.message === "string" ? issue.message : JSON.stringify(issue);
      return path ? `${path}: ${message}` : message;
    })
    .join("; ");

const stringifyErrorField = (error: unknown): string => {
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const issues = (error as { issues?: unknown }).issues;
    if (Array.isArray(issues)) return formatZodIssues(issues as ZodIssue[]);
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }
  return String(error);
};

const readErrorMessage = (errorBody: unknown, status: number) => {
  if (errorBody && typeof errorBody === "object" && errorBody !== null && "error" in errorBody) {
    const message = stringifyErrorField((errorBody as { error: unknown }).error);
    const hookOutput =
      "hook_output" in errorBody && typeof errorBody.hook_output === "string" ? errorBody.hook_output.trim() : "";

    return hookOutput ? `${message}\n${hookOutput}` : message;
  }

  return `Request failed: ${status}`;
};

const processEnvironment = () => (typeof process !== "undefined" && process.env ? process.env : undefined);

export const resolveBaseUrl = (options: ClientOptions) =>
  options.baseUrl ?? processEnvironment()?.PSTDIO_API_URL ?? "http://127.0.0.1:19840";

export const resolveClientUrl = (baseUrl: string, path: string) =>
  path.startsWith("http://") || path.startsWith("https://") ? path : `${baseUrl}${path}`;

const sameOrigin = (left: string, right: string) => {
  try {
    const base = globalThis.location?.href ?? "http://127.0.0.1:19840";
    const destination = new URL(left, base);
    return (
      (destination.protocol === "http:" || destination.protocol === "https:") &&
      destination.origin === new URL(right, base).origin
    );
  } catch {
    return false;
  }
};

export const resolveFetch = (options: ClientOptions) => options.fetch ?? globalThis.fetch;

const resolveToken = (options: ClientOptions) => options.token ?? processEnvironment()?.PSTDIO_API_TOKEN;
const resolveInvocationToken = (options: ClientOptions, baseUrl: string) =>
  options.invocationToken ??
  (sameOrigin(baseUrl, resolveBaseUrl({})) ? processEnvironment()?.PSTDIO_INVOCATION_TOKEN : undefined);

export const createRequestHeaders = (
  options: ClientOptions,
  reqOpts: { headers?: HeadersInit; hasJsonBody?: boolean } = {},
) => {
  const headers = new Headers(reqOpts.headers);
  if (reqOpts.hasJsonBody && !headers.has("content-type")) headers.set("content-type", "application/json");
  const token = resolveToken(options);
  if (token) headers.set("authorization", `Bearer ${token}`);
  return headers;
};

// Raw bodies go to fetch as they are. FormData must not get a JSON content type: fetch sets the
// multipart type with its boundary.
const isRawBody = (body: unknown) =>
  body instanceof ArrayBuffer || ArrayBuffer.isView(body) || body instanceof FormData;

const serializeRequestBody = (body: unknown) => {
  if (body instanceof ArrayBuffer || body instanceof FormData) return body;
  if (ArrayBuffer.isView(body)) {
    if (body.buffer instanceof ArrayBuffer) return body as BodyInit;
    const copy = new Uint8Array(body.byteLength);
    copy.set(new Uint8Array(body.buffer, body.byteOffset, body.byteLength));
    return copy;
  }
  return JSON.stringify(body);
};

export const responseError = async (response: Response) => {
  const errorBody: unknown = await response.json().catch(() => null);
  const message = readErrorMessage(errorBody, response.status);
  const code =
    errorBody && typeof errorBody === "object" && "code" in errorBody && typeof errorBody.code === "string"
      ? errorBody.code
      : undefined;
  const details = errorBody && typeof errorBody === "object" && "details" in errorBody ? errorBody.details : undefined;
  return new PstdioApiError(message, response.status, code, details);
};

export const createRequest = (options: ClientOptions): RequestFn => {
  const baseUrl = resolveBaseUrl(options);
  const fetchFn = resolveFetch(options);

  return async <T>(path: string, reqOpts: RequestOptions = {}): Promise<T> => {
    const url = resolveClientUrl(baseUrl, path);
    const headers = createRequestHeaders(options, {
      headers: reqOpts.headers,
      hasJsonBody: reqOpts.body !== undefined && !isRawBody(reqOpts.body),
    });
    if (!sameOrigin(url, baseUrl)) {
      headers.delete("authorization");
      headers.delete("x-pstdio-invocation-token");
    } else {
      const invocationToken = resolveInvocationToken(options, baseUrl);
      if (invocationToken) headers.set("x-pstdio-invocation-token", invocationToken);
    }
    const requestInit: RequestInit = {
      method: reqOpts.method ?? "GET",
      headers: Object.fromEntries(headers.entries()),
      body: reqOpts.body !== undefined ? serializeRequestBody(reqOpts.body) : undefined,
      signal: reqOpts.signal,
      cache: reqOpts.cache,
      credentials: "same-origin",
      // Custom task headers are not stripped by fetch when it follows cross-origin redirects.
      redirect: headers.has("x-pstdio-invocation-token") ? "error" : "follow",
    };
    try {
      const response = await fetchFn(url, requestInit);
      if (!response.ok) throw await responseError(response);

      if (response.status === 204) return undefined as T;
      if (reqOpts.response === "stream") return response.body as T;
      if (reqOpts.response === "bytes") return new Uint8Array(await response.arrayBuffer()) as T;
      return (await response.json()) as T;
    } catch (error) {
      reqOpts.signal?.throwIfAborted();
      if (error instanceof PstdioApiError || error instanceof SyntaxError) throw error;
      throw new PstdioConnectionError(error);
    }
  };
};
