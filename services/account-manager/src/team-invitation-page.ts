const script = `
const page = location.pathname;
const base = page.slice(0, -"/v1/team-invitation".length);
const key = page;
const joinKey = page + "/join";
const switchKey = page + "/switch";
const actions = document.querySelector("#actions");
const message = document.querySelector("#message");
const title = document.querySelector("h1");
const identity = document.querySelector("#identity");
let secret;
const post = (path, body) => fetch(base + path, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});
const failed = "The account service could not finish that action. Try again.";

function show(...items) {
  const elements = items.map(({ label, icon, primary, run, href }) => {
    const element = document.createElement(href ? "a" : "button");
    const image = icon && document.querySelector("#icon-" + icon);
    if (image) element.append(image.content.cloneNode(true));
    element.append(label);
    if (primary) element.className = "primary";
    if (href) element.href = href;
    else element.onclick = async () => {
      for (const other of elements) other.disabled = true;
      try {
        await run();
      } catch {
        if (elements.includes(actions.firstElementChild)) message.textContent = failed;
      } finally {
        for (const other of elements) other.disabled = false;
      }
    };
    return element;
  });
  actions.replaceChildren(...elements);
}

const providers = {
  google: { label: "Google", endpoint: "https://accounts.google.com/o/oauth2/v2/auth" },
  microsoft: { label: "Microsoft", endpoint: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize" },
  github: { label: "GitHub", endpoint: "https://github.com/login/oauth/authorize" },
};

async function signOut() {
  if (!(await post("/api/auth/sign-out", {})).ok) throw new Error();
}

async function signIn(provider, invitation, { chooseAccount = false, join = false } = {}) {
  const callbackURL = new URL(page, location.origin).href;
  const result = await post("/api/auth/sign-in/social", {
    provider,
    callbackURL,
    errorCallbackURL: callbackURL + "/sign-in-error",
  });
  if (!result.ok) throw new Error();
  const url = new URL((await result.json()).url);
  if (url.origin + url.pathname !== providers[provider].endpoint) throw new Error();
  if (invitation !== secret) return;
  if (chooseAccount) url.searchParams.set("prompt", "select_account");
  // Someone who chose "Sign in to join" has already answered the question the page would ask next.
  if (join) sessionStorage.setItem(joinKey, invitation);
  location.assign(url);
}

const outcomes = {
  consumed: "This invitation has already been used.",
  canceled: "This invitation was canceled.",
  expired: "This invitation expired.",
  unknown: "This invitation is unavailable.",
};

const heading = ({ inviter, teamName }) =>
  inviter ? inviter + " invited you to " + teamName : teamName ? "Join " + teamName : "Team invitation";

function showOutcome(view) {
  sessionStorage.removeItem(key);
  sessionStorage.removeItem(joinKey);
  sessionStorage.removeItem(switchKey);
  secret = null;
  identity.textContent = "";
  if (view.state !== "joined") {
    if (view.link) title.textContent = "Team invitation";
    message.textContent = view.link
      ? "This link no longer works. Ask for a new one."
      : outcomes[view.state] ?? outcomes.unknown;
    show();
    return;
  }
  title.textContent = view.teamName ? "You are in " + view.teamName : "Team invitation";
  message.textContent = "Open the app to get started.";
  const project = view.projectId && encodeURIComponent(view.projectId);
  show(
    {
      label: "Open Prompt Studio",
      primary: true,
      href: project ? "pst://extension-resource/project/" + project + "?extensionId=pstdio&projectId=" + project : "pst://open",
    },
    { label: "Download Prompt Studio", href: "https://prompt.studio" },
  );
}

async function acceptInvitation() {
  const invitation = secret;
  const result = await post("/v1/team-invitation/accept", { secret: invitation }).catch(() => null);
  if (invitation !== secret) return;
  if (result?.ok) {
    const joined = await result.json().catch(() => ({ state: "joined" }));
    if (invitation === secret) showOutcome(joined);
    return;
  }
  // The server may have committed the join before the response was lost.
  if (await readInvitation(invitation) !== "pending") return;
  // The service can say what has to happen first. The link works again after that.
  message.textContent = result?.status === 402 ? (await result.json()).error : failed;
}

function askToSignIn(challenge, invitation, signInFailed) {
  if (challenge.state) {
    showOutcome(challenge);
    return;
  }
  // The provider can return the same account without a question, so ask it to show the choice and do not join by itself.
  const switching = sessionStorage.getItem(switchKey) === invitation;
  title.textContent = heading(challenge);
  identity.textContent = "";
  message.textContent = signInFailed
    ? "Sign-in did not complete. Try again."
    : challenge.link ? "Sign in to join." : "Sign in to see the invitation.";
  show(...challenge.providers.map((provider) => ({
    label: "Continue with " + providers[provider].label,
    icon: provider,
    run: () => signIn(provider, invitation, { chooseAccount: switching, join: challenge.link && !switching }),
  })));
}

async function readInvitation(invitation = secret, signInFailed = false) {
  const result = await post("/v1/team-invitation/inspect", { secret: invitation });
  if (invitation !== secret) return;
  const joining = sessionStorage.getItem(joinKey) === invitation;
  sessionStorage.removeItem(joinKey);
  if (result.status === 401) {
    const challenge = await result.json();
    if (invitation === secret) askToSignIn(challenge, invitation, signInFailed);
    return;
  }
  if (!result.ok) throw new Error();
  const view = await result.json();
  if (invitation !== secret) return;
  title.textContent = heading(view);
  const account = view.signedInAs ?? view.signedInEmail;
  identity.textContent = account ? "Signed in as " + account : "";
  if (view.state === "wrong-identity") {
    const provider = view.provider === "microsoft" ? "microsoft" : "google";
    const { label } = providers[provider];
    message.textContent = "This invitation was sent to a different verified " + label + " account.";
    show({
      label: "Switch " + label + " account",
      run: async () => {
        await signOut();
        await signIn(provider, invitation, { chooseAccount: true });
      },
    });
    return;
  }
  if (view.state !== "pending") {
    showOutcome(view);
    return;
  }
  if (joining && !signInFailed) {
    message.textContent = "Joining…";
    show();
    return acceptInvitation();
  }
  message.textContent = view.opensAllProjects
    ? "You will be able to open every project in this team."
    : "Joining gives you access to the team roster. Projects are shared separately.";
  const join = { label: "Join team", primary: true, run: acceptInvitation };
  if (!view.link) show(join);
  else show(join, {
    label: "Use another account",
    run: async () => {
      await signOut();
      sessionStorage.setItem(switchKey, invitation);
      await readInvitation(invitation);
    },
  });
  return view.state;
}

function loadInvitation() {
  const fragment = location.hash.slice(1);
  const signInFailed = new URLSearchParams(location.search).get("sign-in") === "retry";
  if (fragment || signInFailed) history.replaceState(null, "", page);
  if (fragment) {
    sessionStorage.removeItem(joinKey);
    sessionStorage.removeItem(switchKey);
    if (/^[A-Za-z0-9_-]{43}$/.test(fragment)) sessionStorage.setItem(key, fragment);
    else sessionStorage.removeItem(key);
  }
  secret = sessionStorage.getItem(key);
  title.textContent = "Team invitation";
  identity.textContent = "";
  show();
  if (!secret) {
    message.textContent = "Open the invitation link that the team owner shared with you.";
    return;
  }
  message.textContent = "Checking invitation…";
  const invitation = secret;
  return readInvitation(invitation, signInFailed).catch(() => {
    if (invitation !== secret) return;
    message.textContent = "The invitation could not be loaded. Try again.";
    show({ label: "Try again", run: () => readInvitation(invitation) });
  });
}

window.addEventListener("hashchange", loadInvitation);
loadInvitation();
`;

export const pageStyle = `
:root { color-scheme: light dark; --text: #1a1a1a; --muted: #6b6b6b; --page: #fff; --line: #dcdcdc; --hover: #f4f4f4; }
@media (prefers-color-scheme: dark) {
  :root { --text: #ededed; --muted: #a0a0a0; --page: #161616; --line: #3a3a3a; --hover: #242424; }
}
body { margin: 0; background: var(--page); color: var(--text); font: 14px/20px system-ui, sans-serif; }
main {
  box-sizing: border-box; min-height: 100dvh; padding: 24px;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; text-align: center;
}
h1 { margin: 0; font-size: 20px; line-height: 28px; font-weight: 600; overflow-wrap: anywhere; }
p { margin: 0; color: var(--muted); overflow-wrap: anywhere; }
p:empty { display: none; }
#actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 12px; }
#actions:empty { display: none; }
#actions > * {
  display: inline-flex; align-items: center; gap: 8px; box-sizing: border-box; min-height: 36px; padding: 6px 14px;
  border: 1px solid var(--line); border-radius: 8px; background: transparent; color: var(--text);
  font: inherit; font-weight: 500; text-decoration: none; cursor: pointer;
}
#actions > :hover { background: var(--hover); }
#actions > .primary { background: var(--text); border-color: var(--text); color: var(--page); }
#actions > .primary:hover { opacity: 0.85; }
#actions > :focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
#actions > :disabled { opacity: 0.5; cursor: default; }
svg { width: 16px; height: 16px; fill: currentColor; }
`;

const icon = (name: string, size: number, paths: string) =>
  `<template id="icon-${name}"><svg aria-hidden="true" viewBox="0 0 ${size} ${size}">${paths}</svg></template>`;

// The logos of Google and Microsoft in their own colors. The logo of GitHub has one color, which follows the text.
const icons = [
  icon(
    "google",
    48,
    '<path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>' +
      '<path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>' +
      '<path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>' +
      '<path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>',
  ),
  icon(
    "microsoft",
    24,
    '<path fill="#F25022" d="M2 2h9.5v9.5H2z"/><path fill="#7FBA00" d="M12.5 2H22v9.5h-9.5z"/>' +
      '<path fill="#00A4EF" d="M2 12.5h9.5V22H2z"/><path fill="#FFB900" d="M12.5 12.5H22V22h-9.5z"/>',
  ),
  icon(
    "github",
    24,
    '<path d="M12 .3a12 12 0 0 0-3.8 23.4c.6.1.8-.3.8-.6v-2c-3.3.7-4-1.6-4-1.6-.6-1.4-1.4-1.8-1.4-1.8-1-.7.1-.7.1-.7 1.2 0 1.9 1.2 1.9 1.2 1 1.8 2.8 1.3 3.5 1 0-.8.4-1.3.7-1.6-2.7-.3-5.5-1.3-5.5-6 0-1.2.5-2.3 1.3-3.1-.2-.4-.6-1.6 0-3.2 0 0 1-.3 3.4 1.2a11.5 11.5 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.6.2 2.8.1 3.2.8.8 1.3 1.9 1.3 3.2 0 4.6-2.8 5.6-5.5 5.9.5.4.9 1 .9 2.2v3.3c0 .3.1.7.8.6A12 12 0 0 0 12 .3"/>',
  ),
];

export const contentHash = (text: string) => `'sha256-${new Bun.CryptoHasher("sha256").update(text).digest("base64")}'`;

export const invitationPage = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Prompt Studio team invitation</title>
<style>${pageStyle}</style>
<main>
  <h1>Team invitation</h1>
  <p id="identity"></p>
  <p id="message" role="status">Checking invitation…</p>
  <div id="actions"></div>
</main>
${icons.join("\n")}
<script>${script}</script>
</html>`;

export const invitationHeaders = {
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "content-security-policy": `default-src 'none'; script-src ${contentHash(script)}; style-src ${contentHash(pageStyle)}; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'`,
};
