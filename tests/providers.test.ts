import assert from 'node:assert/strict';
import { mkdtempSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { GET, POST } from '../app/api/providers/route';
import { availableModels, callModel } from '../lib/models';

test('settings hide keys, register models and support OpenRouter without forwarding the key in the payload', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'council-providers-'));
  const previous = { ...process.env };
  const fetch = globalThis.fetch;
  t.after(() => { process.env = previous; globalThis.fetch = fetch; rmSync(dir, { recursive: true, force: true }); });
  process.env.COUNCIL_DATA_DIR = dir;
  process.env.OPENROUTER_API_KEY = 'fallback-test-key';
  process.env.OPENROUTER_MODEL = 'openai/fallback';
  const host = '127.0.0.1:3000';
  const url = `http://${host}/api/providers`;
  const post = (data: unknown, origin = `http://${host}`) => POST(new Request(url, {
    method: 'POST', headers: { host, origin, 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  }));

  assert.equal((await post({ action: 'reset', provider: 'openrouter' }, 'https://remote.invalid')).status, 403);
  const saved = await post({ action: 'save', provider: 'openrouter', key: 'local-test-key', models: ['anthropic/claude-sonnet-4.6'] });
  assert.equal(saved.status, 200);
  assert.ok(!(await saved.text()).includes('local-test-key'));
  assert.equal(statSync(join(dir, 'providers.json')).mode & 0o777, 0o600);
  const model = { provider: 'openrouter', model: 'openai/gpt-4.1-mini' } as const;
  assert.equal((await post({ action: 'save', provider: 'openrouter', models: [model.model] })).status, 200);
  const read = GET(new Request(url, { headers: { host } }));
  assert.ok(!(await read.text()).includes('local-test-key'));
  assert.ok(availableModels().some(item => item.provider === model.provider && item.model === model.model));

  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer local-test-key');
    const body = String(options?.body);
    assert.ok(!body.includes('local-test-key'));
    assert.equal(JSON.parse(body).model, model.model);
    return Response.json({ choices: [{ message: { content: '{"text":"Mock result"}' } }] });
  };
  assert.deepEqual(await callModel(model, 'summary', 'Summarize', {}), { text: 'Mock result' });
  await post({ action: 'reset', provider: 'openrouter' });
  assert.deepEqual(availableModels().filter(item => item.provider === 'openrouter'), [{ provider: 'openrouter', model: 'openai/fallback' }]);
});

test('DeepSeek uses its direct API and parses only the public JSON response', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'council-deepseek-'));
  const { COUNCIL_DATA_DIR, DEEPSEEK_API_KEY, DEEPSEEK_MODEL } = process.env;
  t.after(() => {
    for (const [name, value] of Object.entries({ COUNCIL_DATA_DIR, DEEPSEEK_API_KEY, DEEPSEEK_MODEL })) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    rmSync(dir, { recursive: true, force: true });
  });
  process.env.COUNCIL_DATA_DIR = dir;
  process.env.DEEPSEEK_API_KEY = 'deepseek-test-key';
  process.env.DEEPSEEK_MODEL = 'deepseek-flash,deepseek-v4-pro';
  const model = { provider: 'deepseek', model: 'deepseek-flash' } as const;
  assert.deepEqual(availableModels().filter(item => item.provider === 'deepseek'), [model, { ...model, model: 'deepseek-v4-pro' }]);

  const fetchMock = t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], options?: RequestInit) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(new Headers(options?.headers).get('Authorization'), 'Bearer deepseek-test-key');
    const body = JSON.parse(String(options?.body));
    assert.equal(body.model, model.model);
    assert.deepEqual(body.response_format, { type: 'json_object' });
    assert.deepEqual(body.thinking, { type: 'disabled' });
    assert.match(body.messages[0].content, /JSON/);
    return Response.json({ choices: [{ message: { content: '{"text":"Public reply"}', reasoning_content: 'Not used' } }] });
  });
  assert.deepEqual(await callModel(model, 'summary', 'Summarize', {}), { text: 'Public reply' });
  assert.equal(fetchMock.mock.callCount(), 1);
});
