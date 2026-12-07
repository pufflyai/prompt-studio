import { renderElement } from "@ui-sdk/react/primitive";
import { Children, type ComponentPropsWithRef, type ReactElement } from "react";
import "./simple-card.css";

export interface SimpleCardBodyProps extends ComponentPropsWithRef<"div"> {
  as?: "article" | "section" | "li" | "div";
  asChild?: boolean;
}

export interface SimpleCardProps extends SimpleCardBodyProps {
  variant?: "outline" | "action" | "destructive";
}

const cardPart = (
  slot: string,
  { as = "div", asChild, children, ...props }: SimpleCardBodyProps,
  variant?: SimpleCardProps["variant"],
) => {
  const root = { ...props, "data-slot": slot, "data-variant": variant };
  return asChild
    ? renderElement(as, root, Children.only(children) as ReactElement)
    : renderElement(as, { ...root, children });
};

export const SimpleCard = ({ variant = "outline", ...props }: SimpleCardProps) =>
  cardPart("simple-card", props, variant);

export const SimpleCardBody = (props: SimpleCardBodyProps) => cardPart("simple-card-body", props);
