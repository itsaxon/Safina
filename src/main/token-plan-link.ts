/**
 * 阿里云百炼 Token Plan 中国站的文本提供商（个人版、团队版）与图像、视频
 * Token Plan 共用同一个中国区端点和账户密钥。国际站使用不同端点，不参与联动。
 */
export const LINKED_TOKEN_PLAN_TEXT_PROVIDERS = [
  'qwen-token-plan-individual-cn',
  'qwen-token-plan-cn',
] as const;
export const TOKEN_PLAN_MEDIA_PROVIDER = 'bailian-token-plan';

export type TokenPlanKeyVault = {
  readonly keys: ReadonlyMap<string, string>;
  update(provider: unknown, value: unknown): Promise<void>;
};

export function isLinkedTokenPlanTextProvider(provider: string): boolean {
  return (LINKED_TOKEN_PLAN_TEXT_PROVIDERS as readonly string[]).includes(provider);
}

/**
 * 把文本模型的 Token Plan 密钥镜像到图像或视频的保险库。
 * `previousKey` 是变更前文本模型保存的密钥；移除文本密钥时只清掉与它相同的
 * 镜像副本，不影响用户在图像/视频设置中单独填写的其它密钥。
 */
export async function syncTokenPlanKey(
  vault: TokenPlanKeyVault,
  provider: string,
  key: string | null,
  previousKey?: string,
): Promise<void> {
  const current = vault.keys.get(provider);
  if (key !== null) {
    if (current !== key) await vault.update(provider, key);
    return;
  }
  if (previousKey !== undefined && current === previousKey) {
    await vault.update(provider, null);
  }
}
