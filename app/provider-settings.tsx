'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { providerNames, type ProviderStatus } from '../lib/providers';

async function request(signal?: AbortSignal, data?: object) {
  const response = await fetch('/api/providers', data ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  } : { signal, cache: 'no-store' });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? 'Не удалось обновить настройки.');
  return body.providers as ProviderStatus[];
}

const placeholders = { openai: 'gpt-4.1-mini', anthropic: 'claude-sonnet-4-6', openrouter: 'openai/gpt-4.1-mini', deepseek: 'deepseek-flash' };
type ProviderChange = { provider: ProviderStatus['provider'] } & ({ action: 'save'; models: string[]; key?: string } | { action: 'reset' });

function ProviderForm({ status, busy, change }: {
  status: ProviderStatus; busy: boolean; change: (data: ProviderChange) => Promise<boolean>;
}) {
  const [key, setKey] = useState('');
  const [models, setModels] = useState(status.models.join('\n'));
  const ids = models.split(/[,\s]+/).filter(Boolean);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (await change({ action: 'save', provider: status.provider, models: ids, ...(key.trim() ? { key: key.trim() } : {}) })) setKey('');
  }
  return <form className="provider-form" onSubmit={save} autoComplete="off" aria-label={providerNames[status.provider]}>
    <p className="hint">{status.hasKey ? 'Ключ настроен' : 'Ключ не задан'}{status.source === 'environment' ? ' · из окружения' : ''}</p>
    <label className="field"><span>API-ключ</span><input type="password" value={key} disabled={busy} autoComplete="new-password" maxLength={2048} onChange={event => setKey(event.target.value)} placeholder={status.hasKey ? 'Оставьте пустым, чтобы использовать текущий ключ' : 'Введите API-ключ'} /></label>
    <label className="field"><span>ID моделей</span><textarea value={models} disabled={busy} rows={3} maxLength={4000} onChange={event => setModels(event.target.value)} placeholder={placeholders[status.provider]} /></label>
    <p className="hint">По одному ID на строку или через запятую.{status.provider === 'openrouter' && ' Укажите ID из каталога OpenRouter, например openai/gpt-4.1-mini. Нужна модель с поддержкой JSON-режима.'}</p>
    <p className="hint">Перед сохранением мы отправим каждой модели короткий тестовый запрос без данных чата. Провайдер может его тарифицировать.</p>
    <div className="sheet-actions"><button type="submit" className="button primary" disabled={busy || !ids.length || (!status.hasKey && !key.trim())}>Проверить и сохранить</button>
      {status.source === 'local' && <button type="button" className="button outline" disabled={busy} onClick={() => void change({ action: 'reset', provider: status.provider }).then(ok => { if (ok) setKey(''); })}>Сбросить локальные настройки</button>}</div>
  </form>;
}

export function ProviderSettings({ onChange, onBusy }: { onChange: () => void; onBusy: (state: boolean) => void }) {
  const [statuses, setStatuses] = useState<ProviderStatus[] | null>(null);
  const [active, setActive] = useState<ProviderStatus['provider']>('openrouter');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void request(controller.signal).then(setStatuses, cause => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, []);
  async function change(data: ProviderChange) {
    setChecking(data.action === 'save');
    setBusy(true); onBusy(true); setError(''); setNotice('');
    try {
      setStatuses(await request(undefined, data));
      setNotice(data.action === 'save' ? 'Все модели прошли проверку. Настройки сохранены.' : 'Локальные настройки сброшены.');
      onChange();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось обновить настройки.');
      return false;
    } finally { setChecking(false); setBusy(false); onBusy(false); }
  }
  const selected = statuses?.find(item => item.provider === active);
  return <div className="dialog-body provider-settings">
    <p className="hint">Ключи сохраняются локально на сервере и не показываются повторно. Для прямых подключений нужны отдельные API-ключи OpenAI и Anthropic, а не подписки ChatGPT или Claude.</p>
    {statuses && <div className="provider-tabs" role="group" aria-label="Провайдер">{statuses.map(item => <button key={item.provider} type="button" aria-pressed={active === item.provider} disabled={busy} className={`button ${active === item.provider ? 'primary' : 'outline'}`} onClick={() => { setActive(item.provider); setError(''); setNotice(''); }}>{providerNames[item.provider]}</button>)}</div>}
    {selected && <ProviderForm key={`${active}:${selected.source}:${selected.models.join(',')}`} status={selected} busy={busy} change={change} />}
    {error && <p className="error" role="alert">{error}</p>}
    {checking && <p className="hint" role="status">Проверяем ключ и доступность моделей…</p>}
    {notice && <p className="hint" role="status">{notice}</p>}
    {!statuses && !error && <p className="hint" role="status">Загрузка настроек…</p>}
  </div>;
}
