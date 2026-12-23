import { z } from "zod";
import type { createManagerAuthentication } from "./manager-authentication";
import { DeviceAccessDenied } from "./renewal-errors";
import { previewPath } from "./workspaces/preview-link";

type Authentication = ReturnType<typeof createManagerAuthentication>;
const route =
  /^\/v1\/preview\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\/([a-z][a-z0-9-]{0,19})\/(\d{13})\/([\w-]{43})$/;
const headers = {
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};
const denied = (status: number) => new Response("This preview is unavailable for this account.", { status, headers });

const script = `
document.querySelectorAll("button").forEach(button => button.onclick = async () => {
  button.disabled = true;
  try {
    const callbackURL = location.origin + location.pathname;
    const endpoint = location.pathname.split("/v1/preview/")[0] + "/api/auth/sign-in/social";
    const response = await fetch(endpoint, {method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({provider:button.value,callbackURL,errorCallbackURL:callbackURL+"?retry=1"})});
    if (!response.ok) throw Error();
    const url = new URL((await response.json()).url);
    if (!["https://accounts.google.com","https://login.microsoftonline.com","https://github.com"].includes(url.origin)) throw Error();
    location.assign(url);
  } catch {
    document.querySelector("p").textContent="Sign-in failed. Try again.";
    button.disabled=false;
  }
});
`;
const hash = new Bun.CryptoHasher("sha256").update(script).digest("base64");
function signIn(auth: Authentication, retry: boolean) {
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Prompt Studio Cloud preview</title><main><h1>Prompt Studio Cloud</h1>
  <p role="status">${retry ? "Sign-in failed. Try again." : "Sign in to open this workspace preview."}</p>
  ${auth.supportsSignIn("google") ? '<button value="google">Sign in with Google</button>' : ""}
  ${auth.supportsSignIn("microsoft") ? '<button value="microsoft">Sign in with Microsoft</button>' : ""}
  ${auth.supportsSignIn("github") ? '<button value="github">Sign in with GitHub</button>' : ""}
  </main><script>${script}</script></html>`,
    {
      headers: {
        ...headers,
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": `default-src 'none'; script-src 'sha256-${hash}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'`,
      },
    },
  );
}

export async function previewWeb(auth: Authentication, request: Request, send = fetch) {
  const url = new URL(request.url);
  const match = route.exec(url.pathname);
  const access = auth.workspaceAccess;
  if (!match || !access) return denied(404);
  if (request.method !== "GET" && request.method !== "HEAD") return denied(405);
  const [, workspaceId, name, until, reference] = match;
  const deadline = Number(until);
  if (deadline <= Date.now()) return denied(410);
  if (
    request.method === "HEAD" ||
    ["purpose", "sec-purpose"].some((key) => request.headers.get(key)?.includes("prefetch"))
  )
    return new Response(null, { status: 204, headers });
  try {
    const cookie = request.headers.get("cookie");
    const account = cookie && (await auth.previewAccount(new Headers({ cookie })));
    if (!account) return signIn(auth, url.searchParams.has("retry"));
    const viewer = await access.preview(account, previewPath(workspaceId!, name!), deadline, reference!);
    // Only the configured Workspaces API receives this short-lived, path-scoped grant.
    const response = await send(viewer.url, {
      method: "POST",
      headers: { authorization: `Bearer ${viewer.token}` },
      redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(40000)]),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return denied(response.status >= 500 ? 503 : response.status);
    }
    const invitation = new URL(z.object({ url: z.url() }).parse(await response.json()).url);
    if (
      invitation.protocol !== "https:" ||
      invitation.pathname !== "/.pc/open" ||
      !invitation.searchParams.get("token") ||
      invitation.username ||
      invitation.password ||
      invitation.hash ||
      !invitation.hostname.startsWith(`${workspaceId!.replaceAll("-", "")}-${name}.`)
    )
      return denied(502);
    return new Response(null, { status: 303, headers: { ...headers, location: invitation.href } });
  } catch (error) {
    return denied(error instanceof DeviceAccessDenied ? 403 : 503);
  }
}
