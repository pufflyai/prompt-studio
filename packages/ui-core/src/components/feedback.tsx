/** @jsxImportSource @emotion/react */
import { css, keyframes } from "@emotion/react";
import { CircleCheck, CircleX, Info, TriangleAlert } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { stack, well } from "./layout";

const icons = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleX };

const alertContent = css({
  display: "grid",
  gridTemplateColumns: "auto minmax(0, 1fr)",
  alignItems: "start",
  gap: "var(--pstdio-space-md)",
  padding: "var(--ui-spacing) var(--pstdio-space-md)",
  borderRadius: "var(--ui-radius)",
  "& > svg": { marginBlockStart: "var(--pstdio-space-2xs)" },
  '& [data-slot="button"]': {
    color: "inherit",
    backgroundColor: "transparent",
    borderColor: "color-mix(in srgb, currentColor 40%, transparent)",
    "&:hover:not([data-disabled])": { backgroundColor: "color-mix(in srgb, currentColor 10%, transparent)" },
    "&:focus-visible": { outlineColor: "currentColor" },
  },
});

export const Alert = ({
  tone,
  children,
  end,
  ...props
}: ComponentProps<"div"> & { tone: keyof typeof icons; end?: ReactNode }) => {
  const Icon = icons[tone];
  return (
    <div
      data-slot="alert"
      {...props}
      css={[
        alertContent,
        {
          "--pstdio-alert-tone": `var(--pstdio-fg-${tone})`,
          color: "var(--pstdio-alert-tone)",
          backgroundColor: `var(--pstdio-bg-${tone})`,
        },
        end ? { gridTemplateColumns: "auto minmax(0, 1fr) auto" } : undefined,
      ]}
    >
      <Icon aria-hidden="true" data-pstdio-icon="base" />
      <div>{children}</div>
      {end}
    </div>
  );
};

const pulse = keyframes({ "50%": { opacity: 0.45 } });
const placeholderBar = css({
  blockSize: "var(--pstdio-space-lg)",
  background: "var(--ui-muted)",
  borderRadius: "var(--ui-radius)",
  "@media (prefers-reduced-motion: no-preference)": { animation: `${pulse} 1.8s ease-in-out infinite` },
});

export const Skeleton = (props: ComponentProps<"div">) => <div css={placeholderBar} aria-hidden="true" {...props} />;

export const EmptyState = (props: ComponentProps<"div">) => (
  <div
    css={[
      stack,
      {
        alignContent: "center",
        justifyItems: "center",
        textAlign: "center",
        minBlockSize: "var(--pstdio-empty-height)",
      },
    ]}
    {...props}
  />
);

export const Card = (props: ComponentProps<"article">) => <article css={well} {...props} />;
