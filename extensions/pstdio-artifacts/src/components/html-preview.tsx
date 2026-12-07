import { useEffect, useRef } from "react";
import { previewDocument } from "./html-preview-document";
import { postPreviewTheme } from "./html-preview-theme";

export interface HtmlPreviewProps {
  html: string;
  title: string;
}

/** Execute an artifact without granting it the extension's origin or host bridge. */
export const HtmlPreview = (props: HtmlPreviewProps) => {
  const { html, title } = props;
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    postPreviewTheme(frame.current, title);
    const observer = new MutationObserver(() => postPreviewTheme(frame.current, title));
    observer.observe(window.document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme", "data-color-mode"],
    });
    return () => observer.disconnect();
  }, [title]);
  return (
    <iframe
      ref={frame}
      style={{
        display: "block",
        width: "100%",
        height: "100%",
        minHeight: 0,
        border: 0,
        background: "var(--ui-background)",
      }}
      title={title}
      srcDoc={previewDocument(html)}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      onLoad={() => postPreviewTheme(frame.current, title)}
    />
  );
};
