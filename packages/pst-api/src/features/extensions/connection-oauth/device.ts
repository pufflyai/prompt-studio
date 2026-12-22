import { z } from "zod";
import { ConnectionInputError } from "../extension-connection-transport";
import { type OAuthProvider, oauthUrl, providerRequest, readTokens } from "./provider";
import { bodyReadFailure, providerJson } from "./provider-json";

const responseSchema = z.object({
  device_code: z.string().min(1).max(4096),
  user_code: z.string().regex(/^[A-Za-z0-9 -]{1,64}$/),
  verification_uri: z.url(),
  expires_in: z.number().int().positive(),
  interval: z.number().int().positive().default(5),
});
const pendingSchema = z.object({
  error: z.enum(["authorization_pending", "slow_down"]),
  interval: z.number().int().positive().optional(),
});

// RFC 8628. Only the user code and the verification URL leave the consent service.
export const startDevice = async (
  fetchFn: typeof fetch,
  provider: OAuthProvider,
  scopes: string[],
  now: () => number,
) => {
  const endpoint = new URL(provider.authorizationEndpoint);
  if (new URL(provider.tokenEndpoint).origin !== endpoint.origin)
    throw new ConnectionInputError("The token endpoint must use the device authorization origin.");
  const post = async (url: string, form: URLSearchParams) => {
    form.set("client_id", provider.client.clientId);
    return providerRequest(fetchFn, url, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
      body: form,
    });
  };
  const form = new URLSearchParams();
  if (scopes.length) form.set("scope", scopes.join(" "));
  const start = now();
  const response = await post(endpoint.href, form);
  const data = await providerJson(response);
  const result = responseSchema.safeParse(response.ok ? data : null);
  if (!result.success) throw new ConnectionInputError("The provider could not start device sign-in.");
  const code = result.data;
  const url = oauthUrl(code.verification_uri, endpoint);
  if (
    url.origin !== endpoint.origin ||
    url.search ||
    url.href.includes(code.device_code) ||
    code.user_code.includes(code.device_code)
  )
    throw new ConnectionInputError("Invalid device verification URL or code.");
  let interval = code.interval * 1000;
  const backoff = () => {
    interval = Math.max(interval, Math.min(interval * 2, 60000));
    challenge.nextPoll = now() + interval;
  };
  const attemptId = crypto.randomUUID();
  const challenge = {
    attemptId,
    expiresAt: start + Math.min(code.expires_in, 900) * 1000,
    nextPoll: now() + interval,
    async read() {
      const body = new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        device_code: code.device_code,
      });
      const answer = await post(provider.tokenEndpoint, body).catch(() => null);
      if (!answer || answer.status >= 500 || answer.status === 429) {
        await answer?.body?.cancel().catch(() => undefined);
        backoff();
        return;
      }
      const json = await providerJson(answer);
      if (json === bodyReadFailure) {
        backoff();
        return;
      }
      const pending = pendingSchema.safeParse(json);
      if (pending.success) {
        if (pending.data.error === "slow_down")
          interval = Math.max(interval + 5000, (pending.data.interval ?? 0) * 1000);
        challenge.nextPoll = now() + interval;
        return;
      }
      const tokens = readTokens(provider, body, scopes, now, answer, json);
      if (!tokens) throw new ConnectionInputError("Device authorization was denied.");
      return tokens;
    },
  };
  return { challenge, prompt: { attemptId, authorizationUrl: url.href, userCode: code.user_code } };
};
export type DeviceChallenge = Awaited<ReturnType<typeof startDevice>>["challenge"];
