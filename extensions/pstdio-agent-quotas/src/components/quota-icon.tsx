import { Icon } from "@chakra-ui/react";
import { resolveIconComponent } from "@pstdio/ui";

export const QuotaIcon = (props: { name: string; size?: number }) => {
  const { name, size } = props;
  const boxSize = size === undefined ? "4" : `${size}px`;
  if (name.startsWith("data:image/svg+xml;base64,")) {
    // Harness SVGs pick their colors with prefers-color-scheme, which follows the image's inherited
    // color-scheme. The webview root sets it from the workbench theme, so do not override it here.
    return (
      <Icon boxSize={boxSize} aria-hidden="true" asChild>
        <img src={name} alt="" />
      </Icon>
    );
  }
  const component = resolveIconComponent(name);
  return component ? <Icon as={component} boxSize={boxSize} aria-hidden="true" /> : null;
};
