import { contentHash, pageStyle } from "pst-account-manager/extension";

/** The payment provider sends the browser here after paying, or after leaving its page. */
export const billingPage = (paid: boolean) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Prompt Studio Cloud</title>
<style>${pageStyle}</style>
<main>
  <h1>${paid ? "Cloud is on" : "Prompt Studio Cloud"}</h1>
  <p>${paid ? "Go back to Prompt Studio. It continues where you stopped." : "You can close this page and go back to Prompt Studio."}</p>
  <div id="actions"><a class="primary" href="pst://open">Open Prompt Studio</a></div>
</main>
</html>`;

export const billingPageHeaders = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "referrer-policy": "no-referrer",
  "content-security-policy": `default-src 'none'; style-src ${contentHash(pageStyle)}; frame-ancestors 'none'; base-uri 'none'`,
};
