import { Box, Text } from "@chakra-ui/react";
import { useRef } from "react";
import { boardState, type LiveBoardAdapter } from "@/components/canvas/board-state";
import { ResourceParticipants } from "@/components/canvas/resource-participants";
import { LiveBoard } from "@/components/canvas/live-board";
import { withGalleryTheme } from "../../gallery-frame";

export default { title: "Extensions/UI Canvas/Live design review", decorators: [withGalleryTheme], fullscreen: true };

const local = { camera: { x: 0, y: 0, zoom: 1 }, width: 460, height: 420, selected: "card" };
const bounds = { x: 100, y: 150, width: 160, height: 80 };
const board: LiveBoardAdapter = {
  read: () => local,
  bounds: () => bounds,
  subscribe: () => () => {},
  previewCamera() {},
  cancelDrag() {},
};

const preview = (pointer: { x: number; y: number }) => {
  const connect: Parameters<typeof LiveBoard>[0]["open"] = (update) => {
    const name = "Member 72a109dc";
    const member = { personId: "person", displayName: name };
    const view = { deviceId: "device", viewId: "view" };
    update({ kind: "ready", viewId: "my-view" });
    update({
      kind: "snapshot",
      people: [{ ...member, views: [{ ...view, state: boardState(local, pointer, true) }] }],
    });
    return {
      state: async () => "sent",
      event: async (name, value) => {
        update({ kind: "event", name, value, sender: { ...member, ...view, actor: { kind: "human" } } });
        return "sent";
      },
      close() {},
    };
  };
  return connect;
};

const open = preview({ x: 430, y: 280 });
export const SharedBoard = () => {
  const viewport = useRef<HTMLDivElement>(null);
  return (
    <Box ref={viewport} position="relative" width="full" maxW={local.width} height={local.height}>
      <Text
        position="absolute"
        left={bounds.x}
        top={bounds.y}
        w={bounds.width}
        h={bounds.height}
        textAlign="center"
        p="md"
        bg="bg.muted"
      >
        Review card
      </Text>
      <LiveBoard board={board} viewport={viewport} open={open} />
    </Box>
  );
};

const inside = preview({ x: 195, y: 208 });
export const Rejoin = () => {
  const viewport = useRef<HTMLDivElement>(null);
  return (
    <Box ref={viewport} position="relative" width="full" maxW={local.width} height={local.height}>
      <LiveBoard board={board} viewport={viewport} open={inside} />
    </Box>
  );
};

export const SyncedCanvas = () => (
  <ResourceParticipants
    available
    visible
    people={[{ personId: "self", displayName: "Alex", self: true }]}
    onVisibility={() => {}}
  />
);
