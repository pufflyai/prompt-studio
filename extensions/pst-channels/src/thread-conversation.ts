export type ThreadConversation = {
  schema: 1;
  id: string;
  firstMessageId: string;
  sessionId: string;
  priorSessionId?: string;
};
