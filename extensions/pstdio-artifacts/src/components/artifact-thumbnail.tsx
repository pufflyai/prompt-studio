import { useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { FileCode } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { ArtifactSummary } from "../artifacts";
import { useArtifactTranslations } from "../translations";
import { HtmlPreview } from "./html-preview";

export type LoadArtifactPreview = (item: ArtifactSummary, signal: AbortSignal) => Promise<string>;

export const ArtifactThumbnail = (props: { item: ArtifactSummary; loadPreview: LoadArtifactPreview }) => {
  const { item, loadPreview } = props;
  const visible = useWebviewVisibility();
  const { t } = useArtifactTranslations();
  const container = useRef<HTMLDivElement>(null);
  const [html, setHtml] = useState<string>();
  const readPreview = useEffectEvent((revision: ArtifactSummary, signal: AbortSignal) => loadPreview(revision, signal));
  useEffect(() => {
    if (!visible) return;
    const abort = new AbortController();
    const observer = new IntersectionObserver((entries) => {
      if (abort.signal.aborted || !entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void readPreview(item, abort.signal)
        .then((value) => {
          if (!abort.signal.aborted) setHtml(value);
        })
        .catch(() => {});
    });
    if (container.current) observer.observe(container.current);
    return () => {
      abort.abort();
      observer.disconnect();
    };
  }, [item, visible]);

  return (
    <div ref={container} className="artifact-thumbnail" aria-hidden="true" inert>
      {html === undefined ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            height: "100%",
            color: "var(--ui-muted-foreground)",
          }}
        >
          <FileCode size={16} aria-hidden />
        </div>
      ) : (
        // Render at four times the card viewport so the thumbnail shows a desktop page.
        <div className="artifact-thumbnail-page">
          <HtmlPreview html={html} title={t("library.thumbnail", "Thumbnail: {{title}}", { title: item.title })} />
        </div>
      )}
    </div>
  );
};
