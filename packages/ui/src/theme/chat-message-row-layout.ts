// Shared static row geometry is emitted once. Streaming text must not reserialize it per measured frame.
export const chatMessageRowLayoutCss = {
  ".ps-chat-response-row-layout, .ps-chat-user-row-layout": {
    position: "absolute",
    left: "0",
    width: "100%",
  },
  // The message keeps the first row; the pinned copy spans the whole turn so it stays in view until the next prompt.
  ".ps-chat-user-row-layout": {
    zIndex: 1,
    pointerEvents: "none",
    display: "grid",
    gridTemplateRows: "auto 1fr",
    gridTemplateColumns: "minmax(0, 1fr)",
  },
  ".ps-chat-user-message-layout": {
    position: "relative",
    gridArea: "1 / 1",
    pointerEvents: "auto",
  },
  ".ps-chat-sticky-row-layout": {
    position: "sticky",
    top: "0",
    zIndex: 1,
    gridRow: "1 / -1",
    gridColumn: "1",
    alignSelf: "start",
  },
  ".ps-chat-sticky-row-layout .ai-message__content": {
    pointerEvents: "auto",
  },
  ".ps-chat-response-row-layout[data-chat-row-gap], .ps-chat-user-message-layout[data-chat-row-gap]": {
    pb: "xs",
  },
};
