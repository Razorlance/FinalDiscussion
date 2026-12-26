export const providers = ['openai', 'anthropic', 'openrouter', 'deepseek'] as const;
export type Provider = typeof providers[number];

export const providerNames = {
  openai: 'OpenAI (ChatGPT)', anthropic: 'Anthropic (Claude)', openrouter: 'OpenRouter', deepseek: 'DeepSeek', demo: 'Демо',
};

export type ProviderStatus = {
  provider: Provider;
  models: string[];
  hasKey: boolean;
  source: 'local' | 'environment' | 'none';
};
