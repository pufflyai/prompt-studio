// Shared static row geometry is emitted once. Streaming text must not reserialize it per measured frame.
export const chatMessageRowLayoutCss = {
  ".ps-chat-message-row-layout": {
    position: "absolute",
    left: "0",
    width: "100%",
  },
  ".ps-chat-message-row-layout[data-chat-row-gap]": { pb: "xs" },
  '.ps-chat-message-row-layout[data-chat-message-list-item="user"]': {
    "& > .ai-message__root": { flexDirection: "column", gap: "0" },
    "& .ai-message__content": { gap: "sm" },
  },
  ".ps-chat-user-message-actions": { display: "flex", alignItems: "center", gap: "xs", pt: "2xs" },
};
