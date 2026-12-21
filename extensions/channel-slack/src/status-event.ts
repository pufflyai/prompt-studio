export type Inbound = {
  id: string;
  teamId: string;
  channelId: string;
  threadTs: string;
  messageTs: string;
  supervisor?: boolean;
  botUserId?: string;
};
