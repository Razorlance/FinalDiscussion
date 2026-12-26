export const providers = ['openai', 'anthropic', 'openrouter'] as const;
export type Provider = typeof providers[number];

export const providerNames = {
  openai: 'OpenAI (ChatGPT)', anthropic: 'Anthropic (Claude)', openrouter: 'OpenRouter', demo: 'Демо',
};

export type ProviderStatus = {
  provider: Provider;
  models: string[];
  hasKey: boolean;
  source: 'local' | 'environment' | 'none';
};
