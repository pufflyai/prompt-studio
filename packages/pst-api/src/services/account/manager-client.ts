import { serviceAddress, serviceUrl } from "pst-sync/relay";
import {
  accountSignInProviderSchema,
  managedExtensionHostHeader,
  managedExtensionHostVersion,
} from "pst-sync-contracts";
import { z } from "zod";

// The manager may run under a path, such as https://base.prompt.studio/accounts.
export const managerOriginSchema = z
  .url()
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  })
  .transform(serviceAddress);

export class ManagerRequestDenied extends Error {
  constructor(readonly status: number) {
    super("Account service request denied or unavailable");
  }
}
export const managerRequest = async (
  origin: string,
  path: string,
  token?: string,
  body?: unknown,
  signal?: AbortSignal,
) => {
  const response = await fetch(serviceUrl(origin, path), {
    method: body === undefined ? "GET" : "POST",
    redirect: "error",
    headers: {
      origin: new URL(origin).origin,
      "content-type": "application/json",
      [managedExtensionHostHeader]: managedExtensionHostVersion,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.any([AbortSignal.timeout(30_000), ...(signal ? [signal] : [])]),
  });
  if (!response.ok) throw new ManagerRequestDenied(response.status);
  return response.json() as Promise<unknown>;
};

// The previous discovery response contained only the optional Microsoft capability.
const capabilities = z.union([
  z.object({ google: z.boolean(), microsoft: z.boolean(), github: z.boolean() }),
  z.strictObject({ microsoft: z.boolean() }).transform(({ microsoft }) => ({ google: true, microsoft, github: false })),
]);
export async function readSignInProviders(origin: string, signal?: AbortSignal, allowLegacy = true) {
  try {
    const result = await managerRequest(
      origin,
      "/v1/sign-in-providers",
      undefined,
      undefined,
      AbortSignal.any([AbortSignal.timeout(5000), ...(signal ? [signal] : [])]),
    );
    const supported = capabilities.parse(result);
    return { providers: accountSignInProviderSchema.options.filter((key) => supported[key]), legacy: false };
  } catch (error) {
    // A 404 is a Google-only legacy manager only for a previously selected address.
    if (allowLegacy && error instanceof ManagerRequestDenied && error.status === 404)
      return { providers: accountSignInProviderSchema.options.filter((key) => key === "google"), legacy: true };
    throw error;
  }
}
