/** One local Pi identity. The working directory can be overridden per job. */
export type BotConfig = {
  enabled: boolean;
  name: string;
  avatar: string;
  purpose: string;
  cwd: string;
  memory: string;
};

export type BotApi = {
  get(): Promise<BotConfig>;
  save(patch: Partial<BotConfig>): Promise<BotConfig>;
  createWorker(cwd: string): Promise<string>;
};

export const botChannels = { get: 'bot:get', save: 'bot:save', createWorker: 'bot:create-worker' } as const;
