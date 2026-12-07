import type { ComponentProps, ReactNode } from "react";

interface ParamEditorReadOnlyValueProps extends Omit<ComponentProps<"div">, "children"> {
  children: ReactNode;
  preserveWhitespace?: boolean;
}

export const ParamEditorReadOnlyValue = (props: ParamEditorReadOnlyValueProps) => {
  const { preserveWhitespace = false, style, ...rest } = props;
  return (
    <div
      {...rest}
      style={{
        minWidth: 0,
        fontSize: "var(--pstdio-font-label)",
        whiteSpace: preserveWhitespace ? "pre-wrap" : undefined,
        ...style,
      }}
    />
  );
};
