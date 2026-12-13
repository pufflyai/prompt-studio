import { Box } from "@chakra-ui/react";
import { autoUpdate, hide, offset, shift, useFloating } from "@floating-ui/react-dom";
import { Portal } from "@pstdio/ui";
import type { ReactNode } from "react";

export const StatusReloadNotice = ({ children, onDismiss }: { children: ReactNode; onDismiss: () => void }) => {
  const { refs, floatingStyles, isPositioned, middlewareData } = useFloating({
    placement: "top",
    strategy: "fixed",
    middleware: [offset(4), shift({ padding: 8 }), hide()],
    whileElementsMounted: autoUpdate,
  });
  return (
    <>
      <Box ref={refs.setReference} position="absolute" inset="0" pointerEvents="none" />
      <Portal>
        <Box
          ref={refs.setFloating}
          style={floatingStyles}
          visibility={isPositioned && !middlewareData.hide?.referenceHidden ? "visible" : "hidden"}
          maxW="calc(100vw - 2rem)"
          zIndex="popover"
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.stopPropagation();
            onDismiss();
          }}
        >
          {children}
        </Box>
      </Portal>
    </>
  );
};
