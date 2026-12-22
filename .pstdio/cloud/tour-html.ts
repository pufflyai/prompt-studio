export const tourPath = "/psdev-tour.js";
export const webviewRuntime = /^\/v1\/extensions\/webviews\/[^/]+\/[^/]+\/[^/]+\/runtime$/;
export const addTour = (html: string) => html.replace("</body>", `<script defer src="${tourPath}"></script></body>`);
export const addTracker = (html: string, script: string) =>
  html.replace("</body>", () => `<script>${script.replaceAll("</script", "<\\/script")}</script></body>`);
