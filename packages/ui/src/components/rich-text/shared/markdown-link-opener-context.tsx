import { createContext, useContext } from "react";

/** Opens a link inside the host. Returns false to leave the link to the browser. */
export type MarkdownLinkOpener = (href: string) => boolean;

export const MarkdownLinkOpenerContext = createContext<MarkdownLinkOpener | undefined>(undefined);

export const useMarkdownLinkOpener = () => useContext(MarkdownLinkOpenerContext);
