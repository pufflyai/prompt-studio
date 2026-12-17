// A Prompt Studio page link in Markdown, such as a Supervisor reply's ticket link.
const pageLink = /\[([^\]\n]*)\]\((\/projects\/[^)\s]+)\)/g;
// Code keeps its text exactly.
const code = /(```[\s\S]*?```|`[^`\n]*`)/;

// The pst:// link a page path carries, with the path's project when the link names none.
// Ambiguous or mismatched identities return undefined so Slack never opens the wrong project.
const resourceLink = (path: string) => {
  try {
    const url = new URL(path, "http://dashboard.local");
    const projectId = decodeURIComponent(url.pathname.split("/")[2] ?? "");
    const resources = url.searchParams.getAll("resource");
    if (!projectId || resources.length !== 1) return;
    const link = new URL(resources[0]!);
    if (link.protocol !== "pst:" || link.host !== "extension-resource") return;
    const projects = link.searchParams.getAll("projectId");
    if (link.searchParams.getAll("extensionId").length !== 1 || projects.length > 1) return;
    if (projects[0] && projects[0] !== projectId) return;
    if (!projects.length) link.searchParams.set("projectId", projectId);
    return /[\s()<>]/.test(link.href) ? undefined : link.href;
  } catch {
    return;
  }
};

/**
 * Slack cannot open dashboard paths: they are relative and the dashboard origin is a
 * per-machine address. Rewrite page links that carry a resource to its pst:// link, which
 * opens the desktop app there. Other page links keep their text without a broken link.
 */
export const slackLinks = (markdown: string) =>
  markdown
    .split(code)
    .map((part, index) =>
      index % 2
        ? part
        : part.replace(pageLink, (_link, label: string, path: string) => {
            const href = resourceLink(path);
            return href ? `[${label}](${href})` : label;
          }),
    )
    .join("");
