import { Box, Button, Flex, Text } from "@chakra-ui/react";
import { useState } from "react";
import { Interactive } from "../../../view/canvas-stage.canvas";
import { ResourceParticipants } from "./resource-participants";

export default { title: "Proposals/GH-3360 Live design review", fullscreen: true };
export const SharedBoard = () => {
  const [visible, show] = useState(true);
  const [following, follow] = useState<string>();
  const [back, remember] = useState(false);
  const [pointers, display] = useState(true);
  const [sharing, share] = useState(false);
  const [pulse, setPulse] = useState(false);
  return (
    <Box h="full" position="relative">
      <Interactive />
      <Box position="absolute" top="sm" left="sm" bg="bg" borderRadius="md">
        <ResourceParticipants
          visible={visible}
          available
          people={visible ? [{ displayName: "Member 72a109dc", personId: "person", presenting: "view" }] : []}
          following={following}
          canReturn={back}
          onVisibility={(next) => {
            show(next);
            follow(undefined);
            share(false);
          }}
          onReturn={() => remember(false)}
          onFollow={(id) => {
            follow(id);
            remember(true);
            share(false);
          }}
        >
          <Flex direction="column" gap="xs">
            <Button size="xs" variant="ghost" disabled={!!following} onClick={() => share(!sharing)}>
              {sharing ? "Stop sharing view" : "Share my view"}
            </Button>
            <Button size="xs" variant="ghost" onClick={() => display(!pointers)}>
              {pointers ? "Hide remote pointers" : "Show remote pointers"}
            </Button>
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                setPulse(true);
                setTimeout(() => setPulse(false), 1600);
              }}
            >
              Highlight selection
            </Button>
          </Flex>
        </ResourceParticipants>
      </Box>
      {visible && pointers && (
        <Box
          position="absolute"
          top="42%"
          left="48%"
          pointerEvents="none"
          borderWidth="2px"
          borderStyle="dashed"
          borderColor="border.accent"
          w="34%"
          h="35%"
          bg={pulse ? "bg.emphasized" : undefined}
        >
          <Text bg="bg.inverted" color="fg.inverted" px="xs" w="fit-content" textStyle="body-sm">
            ↖ Member 72a109dc
          </Text>
        </Box>
      )}
    </Box>
  );
};
