import { Skeleton } from "@pstdio/ui-core/components";
import type { ComponentProps } from "react";

const Placeholder = ({ style, ...props }: ComponentProps<typeof Skeleton>) => (
  <Skeleton {...props} style={{ animation: "none", borderRadius: "0.25rem", ...style }} />
);

export const SettingsContentSkeleton = () => (
  <div
    className="pstdio-stack"
    role="status"
    aria-label="Loading settings"
    style={{ gap: "var(--pstdio-space-lg)", paddingInline: "var(--pstdio-space-sm)" }}
  >
    {[2, 3].map((rows, group) => (
      <div key={group} className="pstdio-stack" aria-hidden style={{ gap: "var(--pstdio-space-md)" }}>
        <Placeholder style={{ height: "1rem", width: "8rem" }} />
        {Array.from({ length: rows }, (_, row) => (
          <div
            className="pstdio-row"
            key={row}
            style={{
              justifyContent: "space-between",
              gap: "var(--pstdio-space-xl)",
              paddingBlock: "var(--pstdio-space-md)",
            }}
          >
            <Placeholder style={{ height: "1rem", width: row % 2 === 0 ? "12rem" : "9rem", maxWidth: "100%" }} />
            <Placeholder style={{ height: "2rem", width: "7rem", flexShrink: 0 }} />
          </div>
        ))}
      </div>
    ))}
  </div>
);

export const SettingsNavigationSkeleton = () => (
  <div
    className="pstdio-stack"
    role="status"
    aria-label="Loading navigation"
    style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-xs) var(--pstdio-space-sm)" }}
  >
    {[3, 2, 3, 1].map((rows, group) => (
      <div key={group} className="pstdio-stack" aria-hidden style={{ gap: "var(--pstdio-space-sm)" }}>
        <Placeholder style={{ height: "0.75rem", width: "6rem" }} />
        {Array.from({ length: rows }, (_, row) => (
          <div
            className="pstdio-row"
            key={row}
            style={{ gap: "var(--pstdio-space-lg)", paddingBlock: "var(--pstdio-space-xs)" }}
          >
            <Placeholder style={{ height: "1rem", width: "1rem", flexShrink: 0 }} />
            <Placeholder style={{ height: "1rem", width: row % 2 === 0 ? "9rem" : "7rem", maxWidth: "100%" }} />
          </div>
        ))}
      </div>
    ))}
  </div>
);
