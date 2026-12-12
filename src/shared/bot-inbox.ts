export type BotInboxItem = {
  id: string;
  receivedAt: number;
  source: 'slack' | 'github' | 'linear' | 'local';
  text: string;
  title?: string;
  sender?: string;
  url?: string;
  eventId?: string;
};

export type BotInboxState = {
  enabled: boolean;
  listening: boolean;
  endpoint: string;
  hasKey: boolean;
  items: BotInboxItem[];
  error?: string;
};

export type BotInboxApi = {
  get(): Promise<BotInboxState>;
  setEnabled(enabled: boolean): Promise<BotInboxState>;
  rotateKey(): Promise<string>;
  remove(id: string): Promise<BotInboxState>;
  onChange(listener: (state: BotInboxState) => void): () => void;
};

export const inboxChannels = {
  get: 'bot-inbox:get',
  enabled: 'bot-inbox:enabled',
  rotate: 'bot-inbox:rotate',
  remove: 'bot-inbox:remove',
  change: 'bot-inbox:change',
} as const;
