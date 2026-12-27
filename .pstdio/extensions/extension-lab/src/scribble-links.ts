import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { scribbleDocumentKind, scribbleDocumentPath } from "./scribble-refs";

type Scope = Pick<ExtensionContextBase, "extensionId" | "projectId">;

const noteLink = /\]\(#note\/([^\s)]+)\)/g;
const pageLink = /\]\((?:https?:\/\/[^\s/)]+)?(\/projects\/[^\s?)]+)\?([^\s)]+)\)/g;
const pagePath = ({ projectId, extensionId }: Scope) =>
  `/projects/${encodeURIComponent(projectId)}/extensions/${encodeURIComponent(extensionId)}/${scribbleDocumentPath}`;

export const linkedNoteIds = (markdown: string) => [...markdown.matchAll(noteLink)].map((match) => match[1]!);

/** The native editor opens links to workbench pages in place, so notes link to each other that way while open. */
export const toPageLinks = (markdown: string, scope: Scope) =>
  markdown.replace(noteLink, (_link, id: string) => {
    const query = new URLSearchParams({ resource: `pst://extension-resource/${scribbleDocumentKind.id}/${id}` });
    return `](${pagePath(scope)}?${query})`;
  });

/** Saved notes keep the short form, which names no project. A pasted page address becomes one too. */
export const toNoteLinks = (markdown: string, scope: Scope) =>
  markdown.replace(pageLink, (link, path: string, query: string) => {
    const params = new URLSearchParams(query);
    if (path !== pagePath(scope) || params.size !== 1) return link;
    const [, type, id] = params.get("resource")?.match(/^pst(?:dio)?:\/\/extension-resource\/([^/]+)\/([^/?]+)/) ?? [];
    return type === scribbleDocumentKind.id ? `](#note/${id})` : link;
  });
