export const reasons = {
  expired: "This preview link has expired. Ask for a new link.",
  denied: "This account doesn’t have access to this preview. Try another account or ask for a new link.",
  inactive:
    "This preview isn’t running. It may still be starting or it may have ended. Try again or ask for a new link.",
  ended: "This preview has ended or is no longer available. Ask for a new link.",
  unavailable: "The preview service couldn’t open this preview. Try again later.",
};

export const providers = { google: "Google", microsoft: "Microsoft", github: "GitHub" };

export function previewPage(
  message: string,
  account: string | null,
  enabled: (keyof typeof providers)[],
  script: string,
) {
  const actions = account
    ? `<p>Signed in as <bdi>${account}</bdi></p><button value="sign-out">Sign out to switch accounts</button>`
    : enabled.map((key) => `<button value="${key}">Sign in with ${providers[key]}</button>`).join(" ");
  return `<!doctype html><html lang="en"><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Prompt Studio Cloud preview</title><main><h1>Prompt Studio Cloud</h1>
  <p>${message}</p>
  ${actions}
  <p role="status"></p>
  </main><script>${script}</script></html>`;
}
