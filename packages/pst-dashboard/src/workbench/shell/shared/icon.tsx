import { Icon, type IconProps } from "@chakra-ui/react";
import { resolveIconComponent } from "@pstdio/ui";
import { CircleHelp } from "lucide-react";
import { isNavigationHref } from "pst-api-contracts/extension-kernel";
import { workbenchText } from "@/workbench/model/shared/localization";

export interface WorkbenchIconProps extends Omit<IconProps, "as" | "size"> {
  name?: string;
  size?: number | string;
}

export const WorkbenchIcon = (props: WorkbenchIconProps) => {
  const { name, size = 14, ...rest } = props;
  if (!name) return null;

  const boxSize = typeof size === "number" ? `${size}px` : size;
  if (name.startsWith("data:image/svg+xml;base64,")) {
    return (
      <Icon
        asChild
        boxSize={boxSize}
        flexShrink={0}
        aria-hidden="true"
        colorScheme="light"
        _dark={{ colorScheme: "dark" }}
        {...rest}
      >
        <img alt="" src={name} />
      </Icon>
    );
  }
  const IconComponent = resolveIconComponent(name.trim()) ?? CircleHelp;
  return <Icon as={IconComponent} boxSize={boxSize} flexShrink={0} aria-hidden="true" {...rest} />;
};

export const isExternalLink = (target?: { kind: string }) =>
  target?.kind === "href" && "href" in target && isNavigationHref(target.href, globalThis.location?.origin);

export const externalLinkIcon = (target?: { kind: string }) =>
  isExternalLink(target) ? (
    <WorkbenchIcon
      name="arrow-up-right"
      color="fg.muted"
      aria-hidden={false}
      role="img"
      aria-label={workbenchText("opensInBrowser")}
    />
  ) : undefined;
