const guide = /^(?:\.\/)?(\d+-[^/#]+)\.md(?:#(.+))?$/;
export function guideLink(href: string): { guide?: string; section?: string } | undefined {
  if (href.startsWith("#")) return { section: href.slice(1) };
  const match = guide.exec(href);
  return match ? { guide: match[1], ...(match[2] && { section: match[2] }) } : undefined;
}
/** The anchor that Markdown links use for a heading. */
export const sectionId = (heading: string) =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s/g, "-");
// The page cannot open project files, so it names them instead of showing a link that leads nowhere.
export const linkedMarkdown = (content: string) =>
  content.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (link, label: string, href: string) => {
    if (/^[a-z]+:/i.test(href) || guideLink(href)) return link;
    const path = new URL(href, "file:///docs/guidance/").pathname.slice(1);
    return label.replaceAll("`", "") === path ? `\`${path}\`` : `${label} (\`${path}\`)`;
  });
