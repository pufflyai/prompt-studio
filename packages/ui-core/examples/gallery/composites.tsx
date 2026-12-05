/** @jsxImportSource @emotion/react */
import type { CanvasTheme } from "@pstdio/canvas";
import { Authoring } from "./authoring";
import { Diagram, MarkdownPreview } from "./content";
import { GalleryGrid, stack } from "./layout";

export const AuthoringExamples = () => (
  <GalleryGrid>
    <Authoring />
  </GalleryGrid>
);

export const ContentExamples = ({ theme }: { theme: CanvasTheme }) => (
  <div
    css={[stack, { gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, var(--pstdio-card-wide-width)), 1fr))" }]}
  >
    <Diagram theme={theme} />
    <MarkdownPreview />
  </div>
);
