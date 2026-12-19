export const isNavigationHref = (href: unknown, dashboardOrigin?: string) => {
  if (typeof href !== "string") return false;
  try {
    const { protocol, origin, pathname } = new URL(href);
    if (origin === dashboardOrigin && pathname.startsWith("/projects/")) return false;
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
};

/**
 * A Prompt Studio link the host opens in the app: a dashboard path such as `/projects/<id>/…`
 * or a `pst://extension-resource/…` resource link. Either may name another project.
 */
export const isPromptStudioHref = (href: unknown): href is string =>
  typeof href === "string" &&
  !/\s/.test(href) &&
  (/^\/projects\/[^/?#]+(?:[/?#]|$)/.test(href) || /^pst(?:dio)?:\/\/extension-resource\//i.test(href));
