import { type CSSProperties, forwardRef, type HTMLAttributes } from "react";
import { semanticUiColor } from "@/utils/semantic-ui-color";

export type HeaderVariant = "main" | "narrow" | "input";

const spacingTokens = new Set(["2xs", "xs", "sm", "md", "lg", "xl", "2xl", "3xl"]);
const spacing = (value: string | number | undefined) =>
  typeof value === "string" && spacingTokens.has(value) ? `var(--pstdio-space-${value})` : value;
const length = (value: string | number | undefined) => (value === "full" ? "100%" : value);

export interface HeaderProps extends HTMLAttributes<HTMLElement> {
  variant?: HeaderVariant;
  as?: "header" | "div" | "section" | "nav";
  alignItems?: CSSProperties["alignItems"];
  justifyContent?: CSSProperties["justifyContent"];
  position?: CSSProperties["position"];
  display?: CSSProperties["display"];
  flexDirection?: CSSProperties["flexDirection"];
  flexShrink?: CSSProperties["flexShrink"];
  overflow?: CSSProperties["overflow"];
  overflowX?: CSSProperties["overflowX"];
  overflowY?: CSSProperties["overflowY"];
  bg?: string;
  background?: string;
  borderColor?: string;
  borderBottomWidth?: CSSProperties["borderBottomWidth"];
  borderTopWidth?: CSSProperties["borderTopWidth"];
  gap?: string | number;
  padding?: string | number;
  px?: string | number;
  h?: CSSProperties["height"];
  height?: CSSProperties["height"];
  w?: CSSProperties["width"];
  width?: CSSProperties["width"];
  minW?: CSSProperties["minWidth"];
  minWidth?: CSSProperties["minWidth"];
  minH?: CSSProperties["minHeight"];
}

export const Header = forwardRef<HTMLDivElement, HeaderProps>(function Header(props, ref) {
  const {
    variant = "main",
    as: Element = "header",
    alignItems,
    justifyContent,
    position,
    display,
    flexDirection,
    flexShrink,
    overflow,
    overflowX,
    overflowY,
    bg,
    background,
    borderColor,
    borderBottomWidth,
    borderTopWidth,
    gap,
    padding,
    px,
    h,
    height,
    w,
    width,
    minW,
    minWidth,
    minH,
    style,
    className,
    ...rest
  } = props;

  return (
    <Element
      {...rest}
      ref={ref}
      data-header-variant={variant}
      className={className ? `pstdio-header ${className}` : "pstdio-header"}
      style={{
        alignItems,
        justifyContent,
        position,
        display,
        flexDirection,
        flexShrink,
        overflow,
        overflowX,
        overflowY,
        background: semanticUiColor(background ?? bg),
        borderColor: semanticUiColor(borderColor),
        borderBottomWidth,
        borderTopWidth,
        gap: spacing(gap),
        padding,
        paddingInline: spacing(px),
        height: length(height ?? h),
        width: length(width ?? w),
        minWidth: length(minWidth ?? minW),
        minHeight: length(minH),
        ...style,
      }}
    />
  );
});
