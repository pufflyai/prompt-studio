/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { stack, well } from "@pstdio/ui-core/components";

export { Badge, Disclosure, muted, row, shortcutButton, stack, well } from "@pstdio/ui-core/components";

import type { ReactNode } from "react";

const grid = css({
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, var(--pstdio-card-width)), 1fr))",
  gap: "var(--pstdio-space-lg)",
});

export const GalleryGrid = ({ children }: { children: ReactNode }) => <div css={grid}>{children}</div>;

export const GallerySection = ({ title, children }: { title: string; children: ReactNode }) => (
  <section css={stack}>
    <h2>{title}</h2>
    <GalleryGrid>{children}</GalleryGrid>
  </section>
);

export const Sample = ({
  title,
  children,
  wide,
  className,
}: {
  title: string;
  children: ReactNode;
  wide?: boolean;
  className?: string;
}) => (
  <section
    className={className}
    css={[well, { minInlineSize: 0, alignContent: "start" }, wide && { gridColumn: "1 / -1" }]}
  >
    <h3>{title}</h3>
    {children}
  </section>
);
