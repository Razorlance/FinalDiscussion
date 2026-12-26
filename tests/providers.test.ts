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
  const model = { provider: 'openrouter', model: 'openai/gpt-4.1-mini' } as const;
  const file = join(dir, 'providers.json');
  const initial = 'anthropic/claude-sonnet-4.6';
  const checked: string[] = [];
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions');
    const bearer = new Headers(options?.headers).get('Authorization');
    const body = String(options?.body);
    const payload = JSON.parse(body);
    assert.ok(!body.includes('test-key'));
    if (payload.messages[0].content.includes('API connection test')) {
      assert.equal(payload.messages[1].content, '{}');
      checked.push(payload.model);
      if (payload.model === 'bad/model') return new Response('replacement-test-key', { status: 401 });
      assert.equal(bearer, payload.model === 'good/candidate' ? 'Bearer replacement-test-key' : 'Bearer local-test-key');
      return Response.json({ choices: [{ message: { content: '{"text":"ok"}' } }] });
    }
    assert.equal(bearer, 'Bearer local-test-key');
    assert.equal(payload.model, model.model);
    return Response.json({ choices: [{ message: { content: '{"text":"Mock result"}' } }] });
  };
  const saved = await post({ action: 'save', provider: 'openrouter', key: 'local-test-key', models: [initial] });
  assert.equal(saved.status, 200);
  assert.ok(!(await saved.text()).includes('local-test-key'));
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const rejected = await post({ action: 'save', provider: 'openrouter', key: 'replacement-test-key', models: ['good/candidate', 'bad/model'] });
  assert.equal(rejected.status, 422);
  const failure = await rejected.text();
  assert.match(failure, /bad\/model/);
  assert.ok(!failure.includes('replacement-test-key'));
  assert.deepEqual(availableModels().filter(item => item.provider === 'openrouter'), [{ provider: 'openrouter', model: initial }]);
  assert.equal((await post({ action: 'save', provider: 'openrouter', models: [model.model] })).status, 200);
  const read = GET(new Request(url, { headers: { host } }));
  assert.ok(!(await read.text()).includes('local-test-key'));
  assert.ok(availableModels().some(item => item.provider === model.provider && item.model === model.model));

  assert.deepEqual(checked, [initial, 'good/candidate', 'bad/model', model.model]);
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
