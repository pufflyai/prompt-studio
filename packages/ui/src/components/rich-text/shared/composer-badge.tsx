import { Icon } from "@chakra-ui/react";
import { FileText } from "lucide-react";
import { ResourceBadge } from "@/components/primitives/resource-badge";
import { resolveIconComponent } from "@/utils/resolve-icon-component";

interface ComposerBadgeProps {
  kind: "resource" | "skill";
  text: string;
  icon?: string;
  label?: string;
}

export const ComposerBadge = ({ kind, text, icon, label }: ComposerBadgeProps) => (
  <ResourceBadge
    data-resource-reference={kind === "resource" ? "" : undefined}
    data-skill-reference={kind === "skill" ? "" : undefined}
    display="inline-flex"
    verticalAlign="middle"
    maxW="full"
    size="sm"
    fileName={text}
    tooltip={label ?? false}
    icon={<Icon as={resolveIconComponent(icon ?? "") ?? FileText} boxSize="3" aria-hidden />}
  />
);
