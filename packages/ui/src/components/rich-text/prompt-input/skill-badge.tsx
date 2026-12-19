import { CloseButton, Text } from "@chakra-ui/react";
import { createContext, useContext, useState } from "react";
import { ScopedDialog as Dialog } from "@/utils/scoped-overlays";
import { Portal } from "@/utils/ui-scope";
import { ComposerBadge } from "../shared/composer-badge";
import type { PromptCommand } from "./plugins/command-menu-plugin";

export const SkillCommandsContext = createContext<PromptCommand[]>([]);

// A closed badge does not subscribe to command changes during streaming.
const SkillPreview = ({ name, onClose }: { name: string; onClose: () => void }) => {
  const skill = useContext(SkillCommandsContext).find((command) => command.skillName === name);
  return (
    <Dialog.Root open onOpenChange={(event) => !event.open && onClose()} size="lg" scrollBehavior="inside">
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>{name}</Dialog.Title>
              <Dialog.CloseTrigger asChild>
                <CloseButton size="sm" />
              </Dialog.CloseTrigger>
            </Dialog.Header>
            <Dialog.Body>
              <Text as="pre" whiteSpace="pre-wrap" overflowWrap="anywhere" textStyle="paragraph/S/regular">
                {skill?.skillContent || skill?.description || "This skill is unavailable in this project."}
              </Text>
            </Dialog.Body>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
};

export const SkillBadge = ({ name }: { name: string }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ComposerBadge kind="skill" text={name} icon="book-open" label={name} onOpen={() => setOpen(true)} />
      {open && <SkillPreview name={name} onClose={() => setOpen(false)} />}
    </>
  );
};
