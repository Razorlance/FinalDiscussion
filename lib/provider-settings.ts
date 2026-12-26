import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';
import { providers, type Provider, type ProviderStatus } from './providers';

export const modelIdSchema = z.string().trim().min(1).max(120).regex(/^[\w./:+-]+$/);
const apiKeySchema = z.string().trim().min(1).max(2048).regex(/^[!-~]+$/);
const modelsSchema = z.array(modelIdSchema).min(1).max(30).transform(items => [...new Set(items)]);
const overridesSchema = z.partialRecord(z.enum(providers), z.object({ models: modelsSchema, key: apiKeySchema.optional() }));

export const providerActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), provider: z.enum(providers), models: modelsSchema, key: apiKeySchema.optional() }),
  z.object({ action: z.literal('reset'), provider: z.enum(providers) }),
]);

const env = {
  openai: ['OPENAI_API_KEY', 'OPENAI_MODEL'],
  anthropic: ['ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL'],
  openrouter: ['OPENROUTER_API_KEY', 'OPENROUTER_MODEL'],
  deepseek: ['DEEPSEEK_API_KEY', 'DEEPSEEK_MODEL'],
} as const;

function directory() {
  return resolve(/* turbopackIgnore: true */ process.env.COUNCIL_DATA_DIR || './data');
}

function readOverrides() {
  try {
    return overridesSchema.parse(JSON.parse(readFileSync(resolve(directory(), 'providers.json'), 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
}

function effective(provider: Provider, overrides: ReturnType<typeof readOverrides>) {
  const override = overrides[provider];
  const [keyVar, modelVar] = env[provider];
  const key = override?.key || process.env[keyVar]?.trim() || '';
  const models = override?.models ?? [...new Set((process.env[modelVar] ?? '').split(',').map(item => item.trim()).filter(Boolean))];
  const source = override ? 'local' : key || models.length ? 'environment' : 'none';
  return { key, models, source } as const;
}

export function getProviderKey(provider: Provider) {
  return effective(provider, readOverrides()).key;
}

export function listProviderStatuses(): ProviderStatus[] {
  const overrides = readOverrides();
  return providers.map(provider => {
    const { key, models, source } = effective(provider, overrides);
    return { provider, models, hasKey: !!key, source };
  });
}

export function updateProviderSettings(input: z.infer<typeof providerActionSchema>) {
  const overrides = readOverrides();
  if (input.action === 'reset') delete overrides[input.provider];
  else overrides[input.provider] = { models: input.models, key: input.key ?? overrides[input.provider]?.key };
  const dir = directory();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = resolve(dir, `.providers-${randomUUID()}.tmp`);
  try {
    writeFileSync(tmp, JSON.stringify(overrides), { mode: 0o600, flag: 'wx' });
    renameSync(tmp, resolve(dir, 'providers.json'));
  } finally {
    rmSync(tmp, { force: true });
  }
  return listProviderStatuses();
}
