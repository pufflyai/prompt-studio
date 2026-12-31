import { z } from "zod";
import type { createManagerAuthentication } from "./manager-authentication";
import { previewPage, providers, reasons } from "./preview-page";
import { DeviceAccessDenied } from "./renewal-errors";
import { previewPath } from "./workspaces/preview-link";

type Authentication = ReturnType<typeof createManagerAuthentication>;
const route =
  /^\/v1\/preview\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\/([a-z][a-z0-9-]{0,19})\/(\d{13})\/([\w-]{43})$/;
const recovery =
  /^\/v1\/preview\/resume\/([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})-([a-z][a-z0-9-]{0,19})$/;
const headers = {
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
};
const script = `
document.querySelectorAll("button").forEach(button => button.onclick = async () => {
  button.disabled = true;
  try {
    const callbackURL = location.origin + location.pathname;
    const base = location.pathname.split("/v1/preview/")[0] + "/api/auth/";
    if (button.value === "sign-out") {
      const result = await fetch(base + "sign-out", {method:"POST", headers:{"content-type":"application/json"}, body:"{}"});
      if (!result.ok) throw Error();
      location.replace(callbackURL);
      return;
    }
    const endpoint = base + "sign-in/social";
    const response = await fetch(endpoint, {method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({provider:button.value,callbackURL,errorCallbackURL:callbackURL+"?retry=1"})});
    if (!response.ok) throw Error();
    const url = new URL((await response.json()).url);
    if (!["https://accounts.google.com","https://login.microsoftonline.com","https://github.com"].includes(url.origin)) throw Error();
    location.assign(url);
  } catch {
    document.querySelector('[role="status"]').textContent = button.value === "sign-out"
      ? "Sign-out failed. Try again." : "Sign-in failed. Try again.";
    button.disabled=false;
  }
});
`;
const hash = new Bun.CryptoHasher("sha256").update(script).digest("base64");
type Viewer = Awaited<ReturnType<Authentication["previewAccount"]>>;

async function displayAccount(viewer: Viewer) {
  if (!viewer) return null;
  if (!viewer.provider) return "your current account";
  const provider = providers[viewer.provider];
  const profile = await viewer.profile().catch(() => undefined);
  return profile?.email ? `${profile.email} (${provider})` : provider;
}

async function page(auth: Authentication, status: number, message: string, viewer: Viewer = null) {
  const account = await displayAccount(viewer);
  const enabled = (["google", "microsoft", "github"] as const).filter(auth.supportsSignIn);
  return new Response(previewPage(message, account && Bun.escapeHTML(account), enabled, script), {
    status,
    headers: {
      ...headers,
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": `default-src 'none'; script-src 'sha256-${hash}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'`,
    },
  });
}

function signInMessage(url: URL) {
  return url.searchParams.has("retry") ? "Sign-in failed. Try again." : "Sign in to open this workspace preview.";
}

function previewTarget(path: string) {
  const match = route.exec(path);
  if (match)
    return {
      workspaceId: match[1]!,
      name: match[2]!,
      link: { deadline: Number(match[3]), reference: match[4]! },
    };
  const resume = recovery.exec(path);
  if (resume) return { workspaceId: resume.slice(1, 6).join("-"), name: resume[6]! };
}

export async function previewWeb(
  auth: Authentication,
  request: Request,
  send: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  const url = new URL(request.url);
  const target = previewTarget(url.pathname);
  const access = auth.workspaceAccess;
  if (!target || !access) return new Response("Preview unavailable.", { status: 404, headers });
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response("Method not allowed.", { status: 405, headers });
  const { workspaceId, name, link } = target;
  const expired = () => link && link.deadline <= Date.now();
  if (
    request.method === "HEAD" ||
    ["purpose", "sec-purpose"].some((key) => request.headers.get(key)?.includes("prefetch"))
  )
    return new Response(null, { status: expired() ? 410 : 204, headers });
  let account: Viewer = null;
  try {
    const cookie = request.headers.get("cookie");
    if (cookie) account = await auth.previewAccount(new Headers({ cookie }));
    if (expired()) return page(auth, 410, reasons.expired, account);
    if (!account) return page(auth, 200, signInMessage(url));
    if (!account.id) return page(auth, 403, reasons.denied, account);
    const path = previewPath(workspaceId, name);
    const { deadline, reference } = link ?? (await access.resumePreview(account.id, path));
    const viewer = await access.preview(account.id, path, deadline, reference);
    // Only the configured Workspaces API receives this short-lived, path-scoped grant.
    const response = await send(viewer.url, {
      method: "POST",
      headers: { authorization: `Bearer ${viewer.token}` },
      redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(40000)]),
    });
    return await previewResponse(auth, response, account, workspaceId, name, deadline, !link);
  } catch (error) {
    if (expired()) return page(auth, 410, reasons.expired, account);
    if (error instanceof DeviceAccessDenied) return page(auth, 403, reasons.denied, account);
    return page(auth, 503, reasons.unavailable, account);
  }
}

async function previewResponse(
  auth: Authentication,
  response: Response,
  account: Viewer,
  workspaceId: string,
  name: string,
  deadline: number,
  resume: boolean,
) {
  if (!response.ok) {
    await response.body?.cancel();
    const status = response.status >= 500 ? 503 : response.status;
    if (status === 409) return page(auth, status, deadline <= Date.now() ? reasons.expired : reasons.inactive, account);
    if (status === 404 || status === 410) return page(auth, status, reasons.ended, account);
    return page(auth, status, reasons.unavailable, account);
  }
  const invitation = new URL(z.object({ url: z.url() }).parse(await response.json()).url);
  if (
    invitation.protocol !== "https:" ||
    invitation.pathname !== "/.pc/open" ||
    !invitation.searchParams.get("token") ||
    invitation.username ||
    invitation.password ||
    invitation.hash ||
    !invitation.hostname.startsWith(`${workspaceId.replaceAll("-", "")}-${name}.`)
  )
    return page(auth, 502, reasons.unavailable, account);
  if (resume) invitation.searchParams.set("resume", "1");
  return new Response(null, { status: 303, headers: { ...headers, location: invitation.href } });
}
