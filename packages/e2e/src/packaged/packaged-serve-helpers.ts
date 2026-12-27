import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Page } from "@playwright/test";
import { stopChildProcess } from "../scripts/child-process";
import { registerPendingTestProcess } from "../scripts/pending-test-processes";
import { waitForProcessReady } from "../scripts/process-readiness";
import { PACKAGED_BINARY_PATH } from "./packaged-helpers";
import { stagePackagedPackageCache } from "./packaged-package-cache";

export type RuntimeDescriptor = {
  pid: number;
  instanceId: string;
  ownerType: "desktop" | "persistent";
  origin: string;
  token: string;
  protocolVersion: number;
};

export const runtimeAuthorization = (descriptor: Pick<RuntimeDescriptor, "token">) => ({
  authorization: `Bearer ${descriptor.token}`,
});

// The fixture owns each child's control channel. Windows process signals cannot
// run runtime cleanup, so callers stop it through the descriptor published at readiness.
const runtimeClosers = new WeakMap<ChildProcess, () => Promise<void>>();

// Page loads never sign a browser in (ADR 0054). Sign in the way `pst` does: open a single-use
// login link that a bearer holder created. Wait for the dashboard to use the newly stored
// session before navigating away (ADR 0057). Redemption can skip a separate readiness check.
export const signInBrowser = async (
  page: Page,
  descriptor: Pick<RuntimeDescriptor, "origin" | "token">,
  path = "/",
) => {
  // This one-use control exchange must not leave an idle connection across isolated browsers.
  const response = await fetch(`${descriptor.origin}/runtime/browser-login`, {
    method: "POST",
    headers: { ...runtimeAuthorization(descriptor), connection: "close" },
  });
  if (!response.ok) throw new Error(`Browser login failed with HTTP ${response.status}`);
  const url = new URL(((await response.json()) as { url: string }).url);
  url.pathname = path;
  const redeemed = page.waitForResponse(`${url.origin}/runtime/browser-session`).then(async (session) => {
    if (!session.ok()) throw new Error(`Browser session redemption failed with HTTP ${session.status()}`);
    const { secret } = (await session.json()) as { secret: string };
    if (!secret) throw new Error("Missing browser session");
    return `Bearer ${secret}`;
  });
  const authenticated = page.waitForResponse(async (reply) => {
    const { origin, pathname } = new URL(reply.url());
    if (origin !== url.origin || !(pathname === "/runtime/ready" || pathname.startsWith("/v1/"))) return false;
    const authorization = await reply.request().headerValue("authorization");
    if (!authorization || authorization !== (await redeemed)) return false;
    if (reply.status() === 401) throw new Error("Browser authentication failed with HTTP 401");
    return reply.ok();
  });
  await Promise.all([redeemed, authenticated, page.goto(url.href)]);
};

export interface PackagedRuntimeObservation {
  pid: number;
  descriptor: RuntimeDescriptor | null;
}

export const waitForPackagedReady = async (
  descriptorPath: string,
  child: ChildProcess,
  observe?: (process: PackagedRuntimeObservation) => void,
) => {
  let observedInstance: string | undefined;
  const descriptor = await waitForProcessReady(child, "Packaged runtime", async (signal) => {
    if (!existsSync(descriptorPath)) return;
    const descriptor = JSON.parse(readFileSync(descriptorPath, "utf8")) as RuntimeDescriptor;
    if (descriptor.pid === child.pid && descriptor.instanceId !== observedInstance) {
      observedInstance = descriptor.instanceId;
      observe?.({ pid: descriptor.pid, descriptor });
    }
    const res = await fetch(`${descriptor.origin}/runtime/ready`, {
      headers: runtimeAuthorization(descriptor),
      signal,
    });
    const ready = res.ok ? ((await res.json()) as { instanceId: string; protocolVersion: number }) : null;
    if (
      descriptor.pid === child.pid &&
      descriptor.ownerType === "persistent" &&
      descriptor.origin.startsWith("http://127.0.0.1:") &&
      ready?.instanceId === descriptor.instanceId &&
      ready.protocolVersion === descriptor.protocolVersion
    )
      return descriptor;
  });
  let closed = false;
  let closing: Promise<void> | undefined;
  const close = async () => {
    const lifetime = registerPendingTestProcess(child);
    try {
      if (child.exitCode === null && child.signalCode === null) {
        const response = await fetch(`${descriptor.origin}/runtime/shutdown`, {
          method: "POST",
          headers: { ...runtimeAuthorization(descriptor), "content-type": "application/json" },
          body: JSON.stringify({ instanceId: descriptor.instanceId, force: true }),
          signal: lifetime.signal,
        });
        if (response.status !== 202) throw new Error(`Runtime shutdown failed with HTTP ${response.status}`);
      }
      if (!closed) await once(child, "close", { signal: lifetime.signal });
    } catch (error) {
      await stopChildProcess(child);
      throw error;
    } finally {
      lifetime.finish();
    }
  };
  runtimeClosers.set(child, () => (closing ??= close()));
  child.once("close", () => {
    closed = true;
    runtimeClosers.delete(child);
  });
  return descriptor;
};

// Only pre-upgrade test setup can run the retired host. The compiled product has no engine switch.
export const legacyFixture = Symbol("legacy fixture");
export const startPackagedServe = async (
  tempRoot: string,
  env: Record<string, string> = {},
  binaryPath: string | typeof legacyFixture = PACKAGED_BINARY_PATH,
  observe?: (process: PackagedRuntimeObservation) => void,
  onOutput?: (chunk: Buffer, stream: "stdout" | "stderr") => void,
  signal?: AbortSignal,
) => {
  signal?.throwIfAborted();
  if (process.env.BENCHMARK_RESULTS && (binaryPath === legacyFixture || process.env.E2E_SQLITE === "1"))
    throw new Error("Benchmark capture requires the packaged host without test provider overrides.");
  // Fixture files and the shared package cache do not belong in the application's home.
  const home = env.PSTDIO_HOME ?? join(tempRoot, "sqlite-home");
  const descriptorPath = join(home, "runtime.json");
  const {
    PSTDIO_EXTENSION_SOURCE_ROOT: _sourceRoot,
    PSTDIO_EXTENSION_RELEASE_REF: _releaseRef,
    ...runtimeEnv
  } = process.env;
  const child = spawn(
    binaryPath === legacyFixture ? process.execPath : binaryPath,
    binaryPath === legacyFixture
      ? [join(import.meta.dirname, "../../../pstdio/src/adapters/cli/commands/serve/legacy-serve.fixture.ts")]
      : ["serve", "--foreground", "--owner", "persistent", "--host", "127.0.0.1", "--port", "0"],
    {
      // Run outside the repo root so runtime file access cannot rely on local workspace paths.
      cwd: tempRoot,
      env: {
        ...runtimeEnv,
        HOME: tempRoot,
        PSTDIO_HOME: home,
        PSTDIO_ACCOUNT_FILE: join(home, "native-account.json"),
        PSTDIO_DB_PATH: join(home, "pstdio.db"),
        PSTDIO_DEFAULT_EXTENSIONS: "[]",
        PSTDIO_STORAGE_PATH: join(home, "storage"),
        // Retain setup/shutdown phases after the fixture removes its disposable home.
        PSTDIO_LOG_PATH: join(
          import.meta.dirname,
          "../../test-results/packaged-runtime",
          `${basename(tempRoot)}.jsonl`,
        ),
        ...env,
      },
      stdio: "pipe",
    },
  );
  // A timed-out owner can cancel readiness and already-returned runtimes alike.
  // Keep this fence until exit so a late readiness result cannot admit a live child.
  const abort = () => child.kill("SIGKILL");
  signal?.addEventListener("abort", abort, { once: true });
  child.once("close", () => signal?.removeEventListener("abort", abort));
  if (onOutput) {
    child.stdout?.on("data", (chunk: Buffer) => onOutput(chunk, "stdout"));
    child.stderr?.on("data", (chunk: Buffer) => onOutput(chunk, "stderr"));
  }
  try {
    if (child.pid !== undefined) observe?.({ pid: child.pid, descriptor: null });
    const descriptor = await waitForPackagedReady(descriptorPath, child, observe);
    // Stage the optional cache only after the runtime has admitted its dedicated home.
    stagePackagedPackageCache(home);
    child.stdout!.resume();
    child.stderr!.resume();
    return { child, baseUrl: descriptor.origin, descriptor, home };
  } catch (error) {
    await stopProcess(child);
    throw error;
  }
};

export const stopProcess = async (child: ChildProcess) => {
  const close = runtimeClosers.get(child);
  if (close) await close();
  else await stopChildProcess(child);
};

// Tests for discovery seed an existing installation. Let the compiled host create its
// SQLite database before adding any user-owned extension directories.
export const initializePackagedHome = async (root: string) => {
  const host = await startPackagedServe(root);
  await stopProcess(host.child);
  return host.home;
};
