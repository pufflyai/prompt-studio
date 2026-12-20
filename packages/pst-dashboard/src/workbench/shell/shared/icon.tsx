import { Icon, type IconProps } from "@chakra-ui/react";
import { resolveIconComponent } from "@pstdio/ui";
import { isNavigationHref } from "pstdio-api-contracts/extension-kernel";
import { workbenchText } from "@/workbench/model/shared/localization";

export interface WorkbenchIconProps extends Omit<IconProps, "as" | "size"> {
  name?: string;
  size?: number | string;
}

export const WorkbenchIcon = (props: WorkbenchIconProps) => {
  const { name, size = 14, ...rest } = props;
  if (!name) return null;

  const IconComponent = resolveIconComponent(name);
  if (!IconComponent) return null;

  return (
    <Icon as={IconComponent} boxSize={typeof size === "number" ? `${size}px` : size} aria-hidden="true" {...rest} />
  );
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
