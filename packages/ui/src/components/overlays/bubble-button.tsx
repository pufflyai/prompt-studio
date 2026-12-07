import { Button } from "@ui-sdk/react/button";
import { type ComponentProps, type ComponentPropsWithoutRef, forwardRef, type ReactNode } from "react";
import { Tooltip } from "@/components/primitives/tooltip";
import "./bubble.css";

export interface BubbleButtonProps extends ComponentProps<typeof Button> {
  containerProps?: ComponentPropsWithoutRef<"div">;
  isOpen?: boolean;
  tooltip?: ReactNode;
}

export const BubbleButton = forwardRef<HTMLButtonElement, BubbleButtonProps>(function BubbleButton(props, ref) {
  const { children, className, containerProps, isOpen = false, tooltip, ...rest } = props;
  const { className: containerClass, ...container } = containerProps ?? {};
  const button = (
    <Button
      type="button"
      ref={ref}
      data-variant="outline"
      className={className ? `pstdio-bubble-button ${className}` : "pstdio-bubble-button"}
      {...rest}
    >
      {children}
    </Button>
  );

  return (
    <div
      {...container}
      className={containerClass ? `pstdio-bubble-launcher ${containerClass}` : "pstdio-bubble-launcher"}
      data-open={isOpen}
      inert={isOpen}
      aria-hidden={isOpen}
    >
      {tooltip ? <Tooltip content={tooltip}>{button}</Tooltip> : button}
    </div>
  );
});
