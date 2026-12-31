import { HStack } from "@chakra-ui/react";
import { PaletteShortcut, Tooltip } from "@pstdio/ui";
import type { ReactElement, ReactNode } from "react";
import type { NavigationTarget, WorkbenchCoreContributionContext } from "../../model";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { placeShortcut } from "./shortcut-placement";
import { ShortcutPreview } from "./shortcut-preview";
import { useActionShortcutHint } from "./use-action-shortcut-hint";

interface ShortcutHintProps {
  workbench: WorkbenchCoreContributionContext;
  action?: NavigationTarget;
  children?: ReactNode;
  modeOnly?: boolean;
  menu?: boolean;
  includeLayers?: boolean;
}

const ResolvedShortcutHint = (props: ShortcutHintProps) => {
  const { workbench, action, children, includeLayers } = props;
  const hint = useActionShortcutHint(workbench, action, includeLayers);
  const preview = useWorkbenchStore(workbench.keyboard.store, (state) => state.preview && !state.active);
  if (!hint) return children;
  if (preview && (props.modeOnly || props.menu))
    return (
      <>
        {children}
        <ShortcutPreview binding={hint} />
      </>
    );
  return (
    <HStack gap="xs">
      {children}
      <PaletteShortcut binding={hint.split(" → ")} />
    </HStack>
  );
};

/** Hidden navigation hints must not resolve the whole catalog for every mounted tree row. */
export const WorkbenchShortcutHint = (props: ShortcutHintProps) => {
  const { workbench, action, children, modeOnly } = props;
  const visible = useWorkbenchStore(workbench.keyboard.store, (state) => state.active || state.preview);
  if (!action || (modeOnly && !visible)) return children;
  return <ResolvedShortcutHint {...props} />;
};

export const WorkbenchShortcutTooltip = (
  props: ShortcutHintProps & {
    label: string;
    placement?: "right" | "bottom";
    children: ReactElement;
  },
) => {
  const { workbench, action, includeLayers, children, label, placement = "bottom" } = props;
  const preview = useWorkbenchStore(workbench.keyboard.store, (state) => state.preview && !state.active);
  const hint = useActionShortcutHint(workbench, action, includeLayers);
  const shortcut = hint && <PaletteShortcut binding={hint.split(" → ")} />;
  return (
    <Tooltip
      ref={preview && hint ? placeShortcut : undefined}
      open={preview && hint ? true : undefined}
      positioning={{ placement, hideWhenDetached: true }}
      contentProps={preview ? { pointerEvents: "none" } : undefined}
      content={
        preview && shortcut ? (
          shortcut
        ) : (
          <HStack gap="xs">
            {label}
            {shortcut}
          </HStack>
        )
      }
    >
      {children}
    </Tooltip>
  );
};
