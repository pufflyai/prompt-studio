import type { AccountSignInProvider } from "pst-api-contracts";
import { startNativeLogin } from "./native-login";

/** One device account owner serializes sign-in changes across all of its clients and extensions. */
type SaveLogin = Parameters<typeof startNativeLogin>[1];
export const createNativeLoginRequests = (
  save: (origin: string, ...args: Parameters<SaveLogin>) => ReturnType<SaveLogin>,
  changed: () => void,
  resolveEnrollmentProvider?: (
    origin: string,
    provider: AccountSignInProvider,
  ) => Promise<AccountSignInProvider | undefined>,
) => {
  let current: { id: string; request: ReturnType<typeof startNativeLogin> } | undefined;
  let mutations = Promise.resolve();
  let closed = false;
  let requestOrder = 0;
  let acceptedOrder = 0;
  const serialize = <T>(run: () => Promise<T>) => {
    const result = mutations.then(run);
    mutations = result.then(
      () => {},
      () => {},
    );
    return result;
  };
  const clear = async () => {
    if (!current) return;
    await current.request.close();
    current = undefined;
    changed();
  };
  return {
    start: async (target: string | (() => Promise<string>), provider?: AccountSignInProvider) => {
      if (closed) throw new Error("Account is closed");
      const requested = ++requestOrder;
      const resolving = typeof target !== "string";
      const origin = typeof target === "string" ? target : await mutations.then(target);
      const resolve = provider && resolveEnrollmentProvider;
      // Capability checks must not block cancellation or logout for the active callback.
      const enrollmentProvider = provider && resolve ? await resolve(origin, provider) : provider;
      const assertCurrent = () => {
        if (closed) throw new Error("Account is closed");
        if ((resolving || resolve) && requested < acceptedOrder)
          throw new Error("A newer account action superseded sign-in");
      };
      assertCurrent();
      // A rejected capability check must leave earlier sign-in requests eligible.
      acceptedOrder = requested;
      return serialize(async () => {
        assertCurrent();
        await clear();
        assertCurrent();
        const id = crypto.randomUUID();
        // Even legacy managers can receive the explicit choice in the browser URL.
        const request = startNativeLogin(
          origin,
          (token, signal, user) => save(origin, token, signal, { ...user, provider: enrollmentProvider }),
          changed,
          provider,
        );
        current = { id, request };
        changed();
        return { id, url: request.url };
      });
    },
    status: (id: string) => (current?.id === id ? current.request.status() : ("failed" as const)),
    failure: (id: string) => {
      const error = current?.id === id ? current.request.error() : undefined;
      return error ? { error } : {};
    },
    attempt: () => {
      if (!current) return undefined;
      const error = current.request.error();
      return { id: current.id, status: current.request.status(), ...(error && { error }) };
    },
    cancel: (id: string) =>
      serialize(async () => {
        if (current?.id !== id) return { ok: true, status: "failed" as const };
        if (current.request.status() === "complete") return { ok: false, status: "complete" as const };
        await current.request.close();
        if (current.request.status() === "complete") return { ok: false, status: "complete" as const };
        return { ok: true, status: "failed" as const };
      }),
    logout: <T>(run: () => Promise<T>) => {
      acceptedOrder = ++requestOrder;
      return serialize(async () => {
        await clear();
        return run();
      });
    },
    close() {
      closed = true;
      return serialize(clear);
    },
  };
};
