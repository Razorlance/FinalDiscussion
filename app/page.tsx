'use client';

import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, KeyboardEvent, ReactNode } from 'react';
import { ArrowDownRight, ArrowRight, ArrowUpRight, FileText, Layers, LoaderCircle, Menu, MessageSquare, Paperclip, Pencil, Plus, Settings2, ShieldCheck, Trash2, X } from 'lucide-react';
import type { Attachment, Brief, Model, Run } from '../lib/contracts';
import { ModelSelect, RunView, StageTrack, modelKey, modelName, stageName, stanceName } from './council-ui';
import type { Consent, DelegateEdit } from './council-ui';
import { ProviderSettings } from './provider-settings';
import { MathPreview, MathText } from './math-text';

type Session = { id: string; title: string; updatedAt: string };
type Detail = { id: string; title: string; runs: Run[]; attachments: Attachment[] };
type Material = { attachmentId: string; label: string };
type Modal = (Consent & { preview?: ReactNode }) | { kind: 'rename'; title: string } | { kind: 'preview'; attachment: Attachment } | { kind: 'providers' };

async function api<T>(query = '', init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${query}`, { cache: 'no-store', ...init });
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.error) throw new Error(body?.error ?? `Не удалось выполнить запрос (${response.status}).`);
  if (!body) throw new Error('Сервер не вернул данные.');
  return body as T;
}

function post<T>(action: string, data?: Record<string, unknown>) {
  return api<T>('', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...data }) });
}

const describeError = (cause: unknown) => cause instanceof Error ? cause.message : 'Произошла непредвиденная ошибка.';
const initialTitle = 'Новая сессия';
const briefLabels = { goals: 'Цели', options: 'Варианты', pros: 'Преимущества', cons: 'Недостатки', concerns: 'Риски', facts: 'Факты', gaps: 'Пробелы', questions: 'Вопросы' } as const;

function displayDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '' : new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' }).format(date);
}

function bytes(size: number) {
  return size < 1024 ? `${size} Б` : size < 1024 ** 2 ? `${Math.round(size / 1024)} КБ` : `${(size / 1024 ** 2).toFixed(1)} МБ`;
}

function Mark() {
  return <svg width="34" height="34" viewBox="0 0 34 34" fill="none" aria-hidden="true"><rect x=".5" y=".5" width="33" height="33" rx="7.5" stroke="currentColor" strokeOpacity=".45" /><path d="M17 7v20M7 17h20M10 10l14 14m0-14L10 24" stroke="currentColor"/><circle cx="17" cy="17" r="4" fill="currentColor"/></svg>;
}

function Diagram() {
  return <svg className="diagram" viewBox="0 0 290 252" fill="none" aria-hidden="true">
    <defs><pattern id="diagram-grid" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M 16 0 L 0 0 0 16" stroke="#708681" strokeOpacity=".22" strokeWidth=".65" /></pattern><radialGradient id="diagram-fade"><stop offset="0" stopColor="white"/><stop offset="1" stopColor="white" stopOpacity="0"/></radialGradient><mask id="diagram-mask"><ellipse cx="152" cy="125" rx="146" ry="125" fill="url(#diagram-fade)"/></mask></defs>
    <g mask="url(#diagram-mask)"><rect width="290" height="252" fill="url(#diagram-grid)"/><ellipse cx="152" cy="125" rx="114" ry="111" fill="#557b70" fillOpacity=".13"/></g>
    <path d="M32 125h239M152 15v220" stroke="#657f76" strokeOpacity=".55" strokeDasharray="2 5"/>
    <g stroke="#759486" strokeOpacity=".58"><circle cx="152" cy="125" r="88"/><circle cx="152" cy="125" r="65"/><circle cx="152" cy="125" r="41" strokeDasharray="2 4"/><path d="m152 37 84 61-32 99H100L68 98l84-61Z"/><path d="m152 37 52 160L68 98h168L100 197l52-160Z" strokeOpacity=".36"/></g>
    <g stroke="#d9f2ad" strokeWidth="1.15"><circle cx="152" cy="37" r="5" fill="#d9f2ad"/><circle cx="236" cy="98" r="5" fill="#18211d"/><circle cx="204" cy="197" r="5" fill="#d9f2ad"/><circle cx="100" cy="197" r="5" fill="#18211d"/><circle cx="68" cy="98" r="5" fill="#18211d"/><path d="M152 111v28m-14-14h28m-24-10 20 20m0-20-20 20"/><circle cx="152" cy="125" r="4.5" fill="#d9f2ad"/></g>
    <g fill="#9ab3a4" fontFamily="monospace" fontSize="8"><text x="157" y="22">01</text><text x="248" y="96">02</text><text x="213" y="212">03</text><text x="83" y="213">04</text><text x="49" y="96">05</text></g>
  </svg>;
}

function DialogShell({ title, busy, close, children }: { title: string; busy: boolean; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current;
    const opener = document.activeElement;
    node?.showModal();
    return () => {
      node?.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return <dialog ref={ref} className="dialog" aria-labelledby="dialog-heading" onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
    <div className="dialog-head"><h2 id="dialog-heading">{title}</h2><button type="button" className="icon-button" aria-label="Закрыть окно" disabled={busy} onClick={close}><X size={19} /></button></div>{children}
  </dialog>;
}

export default function Home() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [loadingIndex, setLoadingIndex] = useState(true);
  const [indexError, setIndexError] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [runId, setRunId] = useState('');
  const [compose, setCompose] = useState(false);
  const [question, setQuestion] = useState('');
  const [materials, setMaterials] = useState<Material[]>([]);
  const [count, setCount] = useState<3 | 5 | 7>(5);
  const [chosen, setChosen] = useState<Partial<Run['settings']>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [modal, setModal] = useState<Modal | null>(null);
  const [modalError, setModalError] = useState('');
  const [omittedMaterials, setOmittedMaterials] = useState<number[]>([]);
  const [rename, setRename] = useState('');
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [connection, setConnection] = useState<'connecting' | 'live' | 'retrying'>('connecting');
  const fileInput = useRef<HTMLInputElement>(null);
  const questionInput = useRef<HTMLTextAreaElement>(null);
  const main = useRef<HTMLElement>(null);
  const sessionPanel = useRef<HTMLElement>(null);
  const settingsPanel = useRef<HTMLElement>(null);
  const sessionsToggle = useRef<HTMLButtonElement>(null);
  const settingsToggle = useRef<HTMLButtonElement>(null);
  const selection = useRef<string | null>(null);
  const sequence = useRef(0);
  const posting = useRef(false);

  async function refreshList(signal?: AbortSignal) {
    try {
      const response = await api<{ conversations: Session[]; models: Model[] }>('', { signal });
      setSessions(response.conversations);
      setModels(response.models);
      setIndexError('');
    } catch (cause) { if (!signal?.aborted) setIndexError(describeError(cause)); }
    finally { if (!signal?.aborted) setLoadingIndex(false); }
  }

  async function refreshDetail(id: string, signal?: AbortSignal) {
    const request = ++sequence.current;
    try {
      const next = await api<Detail>(`?conversation=${encodeURIComponent(id)}`, { signal });
      if (selection.current === id && sequence.current === request && !signal?.aborted) {
        setDetail(next);
        setDetailError('');
      }
    } catch (cause) {
      if (selection.current === id && sequence.current === request && !signal?.aborted) setDetailError(describeError(cause));
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => { if (!controller.signal.aborted) void refreshList(controller.signal); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!activeId) return;
    const controller = new AbortController();
    const refresh = () => { void refreshDetail(activeId, controller.signal); };
    refresh();
    let source: EventSource | undefined;
    let retry: ReturnType<typeof setInterval> | undefined;
    const onError = () => {
      setConnection('retrying');
      if (!retry) retry = setInterval(refresh, 4000);
    };
    if (typeof EventSource !== 'undefined') {
      source = new EventSource(`/api/events?conversation=${encodeURIComponent(activeId)}`);
      source.addEventListener('change', refresh);
      source.onopen = () => {
        setConnection('live');
        if (retry) { clearInterval(retry); retry = undefined; }
        refresh();
      };
      source.onerror = onError;
    } else queueMicrotask(() => { if (!controller.signal.aborted) onError(); });
    return () => {
      source?.close();
      if (retry) clearInterval(retry);
      controller.abort();
    };
  }, [activeId]);

  useEffect(() => { if (navigationOpen && sessionsToggle.current?.offsetWidth) sessionPanel.current?.focus(); }, [navigationOpen]);
  useEffect(() => { if (settingsOpen && settingsToggle.current?.offsetWidth) settingsPanel.current?.focus(); }, [settingsOpen]);

  function select(id: string | null, keepDraft = false) {
    selection.current = id;
    sequence.current++;
    setActiveId(id);
    setConnection('connecting');
    setDetail(null);
    setDetailError('');
    setRunId('');
    setCompose(false);
    setNavigationOpen(false);
    setError('');
    if (!keepDraft) { setQuestion(''); setMaterials([]); setCount(5); setChosen({}); }
  }

  async function create(keepDraft = false) {
    const { id } = await post<{ id: string }>('create');
    select(id, keepDraft);
    setSessions((items) => [{ id, title: initialTitle, updatedAt: new Date().toISOString() }, ...items.filter((item) => item.id !== id)]);
    return id;
  }

  async function perform(work: () => Promise<void>, inModal = false) {
    if (posting.current) return;
    posting.current = true;
    setBusy(true);
    setError('');
    setModalError('');
    try { await work(); }
    catch (cause) { (inModal ? setModalError : setError)(describeError(cause)); }
    finally { posting.current = false; setBusy(false); }
  }

  function show(next: Modal) { setModalError(''); setOmittedMaterials([]); setModal(next); }
  const activeRun = detail?.runs.at(-1);
  const run = compose ? undefined : detail?.runs.find((item) => item.id === runId) ?? activeRun;
  const canStartAgain = activeRun && ['complete', 'cancelled'].includes(activeRun.stage);
  const attachments = detail?.attachments ?? [];
  const knownModel = (model?: Model) => models.find((item) => model && modelKey(item) === modelKey(model));
  const defaultModel = knownModel(chosen.default) ?? models[0];
  const settings = defaultModel ? { default: defaultModel, secretary: knownModel(chosen.secretary) ?? defaultModel, arbiter: knownModel(chosen.arbiter) ?? defaultModel } : null;
  const displayedSettings = run?.settings ?? settings;
  const title = detail?.title ?? sessions.find((item) => item.id === activeId)?.title ?? initialTitle;
  const selectedFragments = materials.flatMap((material) => {
    const attachment = attachments.find((item) => item.id === material.attachmentId);
    const fragment = attachment?.fragments.find((item) => item.label === material.label);
    return attachment && fragment ? [{ ...material, filename: attachment.name, text: fragment.text }] : [];
  });
  const selectedFileCount = new Set(selectedFragments.map(({ attachmentId }) => attachmentId)).size;
  const materialError = selectedFileCount > 5 ? 'Можно включить не более 5 файлов.'
    : selectedFragments.length > 150 ? 'Можно включить не более 150 фрагментов.'
    : selectedFragments.reduce((total, item) => total + item.text.length, 0) > 24000 ? 'Выбрано больше 24 000 символов. Уберите часть фрагментов.' : '';

  function start(event: FormEvent) {
    event.preventDefault();
    if (busy || !settings || !question.trim() || materialError) return;
    setSettingsOpen(false);
    show({ title: 'Начать обсуждение?', description: 'Вопрос и перечисленные ниже фрагменты будут переданы модели секретаря. Остальные файлы и фрагменты не отправляются.', confirm: 'Подтвердить запуск', action: 'start',
      data: { question: question.trim(), count, settings, materials: selectedFragments.map(({ attachmentId, label }) => ({ attachmentId, label })) },
      preview: <div className="consent-preview"><p><strong>Модель секретаря:</strong> {modelName(settings.secretary)}</p><p className="prose"><strong>Вопрос:</strong> {question.trim()}</p>{selectedFragments.length > 0 ? <MaterialPreview materials={selectedFragments} /> : <p className="hint">Материалы не выбраны.</p>}</div>,
    });
  }

  function requestRun(consent: Consent) {
    if (!run) return;
    const brief = (consent.data?.brief as Brief | undefined) ?? run.brief;
    const assignments = consent.data?.assignments as Record<string, Model> | undefined;
    const edits = consent.data?.edits as Record<string, DelegateEdit> | undefined;
    let preview: ReactNode;
    if (consent.action === 'approve-brief' || consent.action === 'start-council') {
      preview = <div className="consent-preview">
        <p><strong>Модель арбитра:</strong> {modelName(run.settings.arbiter)}</p>
        {assignments && <ul>{run.personas.map((persona) => <li key={persona.id}>{persona.name}, {edits?.[persona.id]?.role ?? persona.role}: {modelName(assignments[persona.id])}{edits?.[persona.id] && <p>{stanceName[edits[persona.id].stance]}: {edits[persona.id].position}</p>}</li>)}</ul>}
        {brief && <details className="fold"><summary>Бриф к отправке</summary><div className="round-body"><p className="prose"><MathText text={brief.question} /></p>{brief.urgent && <p>Срочный вопрос</p>}{(Object.keys(briefLabels) as (keyof typeof briefLabels)[]).map((key) => brief[key].length > 0 && <div key={key}><h3>{briefLabels[key]}</h3><ul>{brief[key].map((item, index) => <li key={index}><MathText text={item} /></li>)}</ul></div>)}</div></details>}
        {consent.action === 'start-council' && (run.materials.length > 0 ? <MaterialPreview materials={run.materials} /> : <p className="hint">Материалы не выбраны.</p>)}
      </div>;
    } else if (typeof consent.data?.answers === 'string' && consent.data.answers) {
      preview = <div className="consent-preview">{consent.action === 'secretary-clarify' && <p><strong>Модель секретаря:</strong> {modelName(run.settings.secretary)}</p>}<p className="prose">{consent.data.answers}</p></div>;
    }
    show({ ...consent, preview });
  }

  async function sendComment(text: string, recipientId?: string) {
    if (!run || !activeId || posting.current) return false;
    let sent = false;
    await perform(async () => {
      await post('discuss', { conversationId: activeId, runId: run.id, text, recipientId });
      sent = true;
      await refreshDetail(activeId);
    });
    return sent;
  }

  async function confirm(consent: Consent) {
    await perform(async () => {
      const id = selection.current ?? (consent.action === 'start' ? await create(true) : null);
      if (!id) return;
      await post(consent.action, { conversationId: id, ...consent.data, ...(consent.action === 'approve-brief' ? { omittedMaterials } : {}) });
      if (consent.action === 'delete') select(null);
      else {
        if (consent.action === 'start') { setRunId(''); setCompose(false); setMaterials([]); setQuestion(''); }
        if (consent.action === 'remove-attachment') setMaterials((items) => items.filter((item) => item.attachmentId !== consent.data?.attachmentId));
        await refreshDetail(id);
      }
      setModal(null);
      void refreshList();
    }, true);
  }

  function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    void perform(async () => {
      const id = selection.current ?? await create(true);
      const form = new FormData();
      form.set('conversationId', id);
      form.set('file', file);
      await api<Attachment>('', { method: 'POST', body: form });
      await refreshDetail(id);
      setSettingsOpen(true);
      void refreshList();
    });
  }

  function toggleMaterial(attachmentId: string, label: string, checked: boolean) {
    setMaterials((items) => checked ? [...items, { attachmentId, label }] : items.filter((item) => item.attachmentId !== attachmentId || item.label !== label));
  }

  function dismissPanel(panel: 'sessions' | 'settings') {
    if (panel === 'sessions') { setNavigationOpen(false); sessionsToggle.current?.focus(); }
    else { setSettingsOpen(false); settingsToggle.current?.focus(); }
  }

  function handlePanelKey(event: KeyboardEvent<HTMLElement>, panel: 'sessions' | 'settings') {
    if (event.key === 'Escape' && (panel === 'sessions' ? navigationOpen && sessionsToggle.current?.offsetWidth : settingsOpen && settingsToggle.current?.offsetWidth)) {
      event.preventDefault();
      dismissPanel(panel);
    }
  }

  return <div className="workspace">
    <a href="#main-content" className="skip-link">К основному содержимому</a>
    <aside id="sessions-panel" ref={sessionPanel} tabIndex={-1} onKeyDown={(event) => handlePanelKey(event, 'sessions')} className={`left-panel ${navigationOpen ? 'panel-open' : ''}`} aria-label="Сессии">
      <div className="wordmark"><Mark /><div><strong>Коллегиум</strong><span>РАБОЧАЯ КОМНАТА СОВЕТА</span></div></div>
      <button className="icon-button mobile-panel-close" aria-label="Закрыть сессии" onClick={() => dismissPanel('sessions')}><X size={19} /></button>
      <button className="button new-session" disabled={busy} onClick={() => void perform(async () => { await create(); main.current?.focus(); void refreshList(); })}><Plus size={17} /> Новая сессия <ArrowUpRight className="edge-icon" size={15} /></button>
      <nav aria-label="История сессий" className="sessions"><p className="eyebrow sidebar-heading">ИСТОРИЯ СЕССИЙ <span>{String(sessions.length).padStart(2, '0')}</span></p>
        {sessions.length ? <ul>{sessions.map((session) => <li key={session.id}><button className="session-item" aria-current={session.id === activeId ? 'page' : undefined} disabled={busy} onClick={() => { if (session.id !== selection.current) select(session.id); else setNavigationOpen(false); main.current?.focus(); }}><MessageSquare size={16} /><span>{session.title || initialTitle}</span><time dateTime={String(session.updatedAt)}>{displayDate(session.updatedAt)}</time></button></li>)}</ul> : <p className="sidebar-empty">{loadingIndex ? 'Загрузка сессий…' : 'Здесь появятся ваши сессии.'}</p>}
      </nav>
    </aside>

    <main id="main-content" className="center-panel" tabIndex={-1} ref={main}>
      <header className="toolbar">
        <button ref={sessionsToggle} className="icon-button mobile-control" aria-label="Сессии" aria-expanded={navigationOpen} aria-controls="sessions-panel" onClick={() => { setNavigationOpen(!navigationOpen); setSettingsOpen(false); }}><Menu size={20} /></button>
        <div className="breadcrumb"><span>Совет</span><span aria-hidden="true">/</span><strong>{title}</strong></div>
        {activeId && <div className="toolbar-actions">
          <button className="icon-button" aria-label="Переименовать сессию" title="Переименовать сессию" disabled={busy} onClick={() => { setRename(title); show({ kind: 'rename', title: 'Переименовать сессию' }); }}><Pencil size={15} /></button>
          <button className="icon-button" aria-label="Удалить сессию" title="Удалить сессию" disabled={busy} onClick={() => show({ title: 'Удалить сессию?', description: 'Материалы и протокол этой сессии будут удалены из приложения без возможности восстановления. Копии данных у поставщиков моделей не удаляются.', confirm: 'Подтвердить удаление', action: 'delete' })}><Trash2 size={16} /></button>
        </div>}
        <button ref={settingsToggle} className="icon-button mobile-control" aria-label="Настройки и материалы" aria-expanded={settingsOpen} aria-controls="settings-panel" onClick={() => { setSettingsOpen(!settingsOpen); setNavigationOpen(false); }}><Settings2 size={20} /></button>
      </header>
      <StageTrack run={run} />
      <div className="main-content">
        {indexError && <div className="error" role="alert">{indexError} <button className="text-button" onClick={() => void refreshList()}>Обновить список</button></div>}
        {detailError && activeId && <div className="error" role="alert">{detailError} <button className="text-button" onClick={() => void refreshDetail(activeId)}>Обновить сессию</button></div>}
        {error && <p className="error" role="alert">{error}</p>}
        {Boolean(detail?.runs.length) && <div className="run-picker">
          {(detail?.runs.length ?? 0) > 1 && <label className="field"><span>Обсуждение в сессии</span><select value={compose ? '' : run?.id ?? ''} disabled={busy} onChange={(event) => { setRunId(event.target.value); setCompose(false); }}>
            {compose && <option value="" disabled>Новое обсуждение</option>}
            {detail?.runs.map((item, index) => <option key={item.id} value={item.id}>{index + 1}. {item.question.slice(0, 75)} · {stageName[item.stage]}</option>)}
          </select></label>}
          {canStartAgain && <button className="button outline" disabled={busy} onClick={() => { setCompose(!compose); if (!compose) requestAnimationFrame(() => questionInput.current?.focus()); }}>{compose ? <MessageSquare size={15} /> : <Plus size={15} />}{compose ? 'К протоколу' : 'Новое обсуждение'}</button>}
        </div>}
        {activeId && !detail && !detailError ? <div className="loading" role="status"><LoaderCircle className="spin" size={19} /> Открываем сессию…</div> : run ? <RunView run={run} models={models} busy={busy} request={requestRun} send={sendComment} /> : !detailError && <>
          <section className="hero" aria-labelledby="welcome-heading">
            <div className="hero-copy"><p className="eyebrow"><span className="index-dot" /> КОМНАТА ДЛЯ РЕШЕНИЙ</p><h1 id="welcome-heading">Поставьте вопрос<br className="desktop-break" /> на <em>совет.</em></h1><p>Разберите сложный выбор с несколькими точками зрения. Совет взвесит аргументы, проголосует и объяснит своё решение.</p></div>
            <Diagram />
          </section>
          <form className="composer" onSubmit={start}>
            <div className="composer-label"><label htmlFor="question"><span className="field-index" aria-hidden="true">01</span> Вопрос для совета</label><ArrowDownRight size={17} aria-hidden="true" /></div>
             <textarea id="question" ref={questionInput} rows={4} maxLength={8000} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Что вы хотите решить? Опишите ситуацию и варианты, если они уже есть." />
             <MathPreview text={question} hint />
            {materialError && <p className="composer-warning" role="status">{materialError}</p>}
            <div className="composer-actions">
              <button type="button" className="button ghost attach-button" disabled={busy} onClick={() => fileInput.current?.click()}><Paperclip size={17} /> Добавить материал</button>
              <button type="submit" className="button primary" disabled={busy || !settings || !question.trim() || Boolean(materialError)}>Начать обсуждение <ArrowRight size={17} /></button>
            </div>
          </form>
          <p className="privacy-note"><ShieldCheck size={15} /> Вопрос и материалы не отправляются моделям без вашего подтверждения.</p>
        </>}
      </div>
      <footer className="workspace-footer"><span>КОЛЛЕГИУМ / РАБОЧЕЕ ПРОСТРАНСТВО</span><span><span className={`status-dot ${activeId && connection === 'retrying' ? 'reconnecting' : ''}`} />{!activeId ? 'ОЖИДАНИЕ СЕССИИ' : connection === 'live' ? 'СВЯЗЬ АКТИВНА' : connection === 'retrying' ? 'ВОССТАНОВЛЕНИЕ СВЯЗИ' : 'ПОДКЛЮЧЕНИЕ'}</span></footer>
    </main>

    <aside id="settings-panel" ref={settingsPanel} tabIndex={-1} onKeyDown={(event) => handlePanelKey(event, 'settings')} className={`right-panel ${settingsOpen ? 'panel-open' : ''}`} aria-label="Настройки и материалы">
      <header className="side-title"><Settings2 size={17} /><h2>Конфигурация</h2><span>01—02</span><button className="icon-button mobile-panel-close" aria-label="Закрыть настройки и материалы" onClick={() => dismissPanel('settings')}><X size={19} /></button></header>
      <details className="inspector" open><summary><span className="section-index" aria-hidden="true">01</span> Состав и модели</summary><div className="inspector-body">
        <fieldset className="counts" disabled={busy || Boolean(run)}><legend>Участников совета</legend><div>{([3, 5, 7] as const).map((value) => <label key={value}><input type="radio" name="council-size" value={value} checked={(run?.count ?? count) === value} onChange={() => setCount(value)} /><span>{value}</span></label>)}</div></fieldset>
        <ModelSelect label="Модель по умолчанию" models={models} model={displayedSettings?.default} disabled={busy || Boolean(run)} onChange={(model) => setChosen({ ...chosen, default: model })} />
        <ModelSelect label="Модель секретаря" models={models} model={displayedSettings?.secretary} disabled={busy || Boolean(run)} onChange={(model) => setChosen({ ...chosen, secretary: model })} />
        <ModelSelect label="Модель арбитра" models={models} model={displayedSettings?.arbiter} disabled={busy || Boolean(run)} onChange={(model) => setChosen({ ...chosen, arbiter: model })} />
        <button type="button" className="button outline" disabled={busy} onClick={() => show({ kind: 'providers' })}><Settings2 size={15} /> API-провайдеры</button>
        {!loadingIndex && !models.length && <p className="hint">Добавьте API-ключ и модель в настройках провайдеров, чтобы начать обсуждение.</p>}
      </div></details>
      <details className="inspector" open><summary><span className="section-index" aria-hidden="true">02</span> Материалы <span className="panel-count" aria-hidden="true">{run ? run.materials.length : attachments.length}</span></summary><div className="inspector-body">
        {run ? <>{run.materials.length ? <MaterialPreview materials={run.materials} /> : <p className="hint">В это обсуждение не включены материалы.</p>}</> : <>
          <p className="hint">Выберите фрагменты, которые нужно передать совету.</p>
          {selectedFragments.length > 0 && <p className="hint">Выбрано фрагментов: {selectedFragments.length}{materialError && <span className="warning"> {materialError}</span>}</p>}
          {attachments.length ? <ul className="attachment-list">{attachments.map((attachment) => <li key={attachment.id}>
            <div className="attachment-name"><FileText size={15} /><button className="text-button" onClick={() => show({ kind: 'preview', attachment })} aria-label={`Предпросмотр: ${attachment.name}`}>{attachment.name}</button><button className="icon-button" disabled={busy} aria-label={`Удалить файл: ${attachment.name}`} onClick={() => show({ title: 'Удалить файл?', description: `Файл «${attachment.name}» будет удалён из материалов сессии.`, confirm: 'Подтвердить удаление', action: 'remove-attachment', data: { attachmentId: attachment.id } })}><X size={15} /></button></div>
            <small>{bytes(attachment.size)}{attachment.truncated ? ' · Извлечено частично' : ''}</small>
            {attachment.fragments.map((fragment) => <label className="check-line fragment-choice" key={fragment.label}><input type="checkbox" disabled={busy} checked={materials.some((item) => item.attachmentId === attachment.id && item.label === fragment.label)} onChange={(event) => toggleMaterial(attachment.id, fragment.label, event.target.checked)} /><span>Включить {fragment.label}</span></label>)}
          </li>)}</ul> : <div className="empty-files"><Layers size={19} /><span>Материалы не добавлены</span></div>}
          <button className="button outline side-upload" disabled={busy} onClick={() => fileInput.current?.click()}><Paperclip size={15} /> Загрузить файл</button>
          <small className="file-types">PDF / DOCX / TXT / MD</small>
        </>}
      </div></details>
      <div className="right-footer"><p className="eyebrow">ПРИНЦИП РАБОТЫ</p><p>Разные взгляды.<br />Один протокол.</p></div>
    </aside>
    <input ref={fileInput} className="visually-hidden" type="file" aria-label="Прикрепить файл" tabIndex={-1} disabled={busy || Boolean(run)} accept=".pdf,.docx,.txt,.md" onChange={upload} />

    {modal && 'kind' in modal && modal.kind === 'providers' && <DialogShell title="API-провайдеры" close={() => setModal(null)} busy={busy}>
      <ProviderSettings onChange={() => void refreshList()} onBusy={setBusy} />
    </DialogShell>}
    {modal && 'kind' in modal && modal.kind === 'preview' && <DialogShell title={modal.attachment.name} close={() => setModal(null)} busy={busy}>
      <div className="dialog-body"><p className="hint">{bytes(modal.attachment.size)} · Фрагментов: {modal.attachment.fragments.length}</p>{modal.attachment.truncated && <p className="hint">Текст извлечён частично.</p>}{modal.attachment.fragments.map((fragment) => <section key={fragment.label} className="preview-fragment"><h3>{fragment.label}</h3><p className="prose">{fragment.text}</p></section>)}</div>
    </DialogShell>}
    {modal && 'kind' in modal && modal.kind === 'rename' && <DialogShell title={modal.title} close={() => setModal(null)} busy={busy}>
      <form onSubmit={(event) => { event.preventDefault(); if (!activeId || !rename.trim()) return; void perform(async () => { await post('rename', { conversationId: activeId, title: rename.trim() }); await refreshDetail(activeId); setModal(null); void refreshList(); }, true); }}>
        <div className="dialog-body"><label className="field"><span>Название сессии</span><input maxLength={100} value={rename} onChange={(event) => setRename(event.target.value)} autoFocus /></label>{modalError && <p className="error" role="alert">{modalError}</p>}</div>
        <div className="dialog-actions"><button type="button" className="button outline" onClick={() => setModal(null)} disabled={busy}>Назад</button><button type="submit" className="button primary" disabled={busy || !rename.trim()}>Сохранить название</button></div>
      </form>
    </DialogShell>}
    {modal && 'action' in modal && <DialogShell title={modal.title} close={() => setModal(null)} busy={busy}>
      <div className="dialog-body"><p>{modal.description}</p>{modal.preview}
        {modal.action === 'approve-brief' && Boolean(run?.materials.length) && <fieldset className="consent-preview">
          <legend>Фрагменты для арбитра и совета</legend>
          <p className="hint">Снятие отметки исключает фрагмент из дальнейших запросов. Если секретарь уже перенёс детали в бриф, измените сам бриф.</p>
          {run?.materials.map((material, index) => <div key={index}>
            <label className="check-line"><input type="checkbox" checked={!omittedMaterials.includes(index)} disabled={busy} onChange={event => {
              const include = event.currentTarget.checked;
              setOmittedMaterials(items => include ? items.filter(item => item !== index) : [...items, index]);
            }} /> Включить {material.label}</label>
            {!omittedMaterials.includes(index) && <details className="fold"><summary>Текст фрагмента</summary><p className="prose round-body">{material.text}</p></details>}
          </div>)}
        </fieldset>}
        {modalError && <p className="error" role="alert">{modalError}</p>}</div>
      <div className="dialog-actions"><button className="button outline" onClick={() => setModal(null)} disabled={busy} autoFocus>Назад</button><button className={`button ${modal.action === 'delete' || modal.action === 'cancel' ? 'danger' : 'primary'}`} disabled={busy} onClick={() => void confirm(modal)}>{busy ? <LoaderCircle size={16} className="spin" /> : null}{modal.confirm}</button></div>
    </DialogShell>}
  </div>;
}

function MaterialPreview({ materials }: { materials: { filename: string; label: string; text: string }[] }) {
  return <div className="material-preview">{materials.map((material, index) => <details className="fold" key={`${material.filename}:${material.label}:${index}`}><summary>{material.filename} · {material.label}</summary><p className="prose round-body">{material.text}</p></details>)}</div>;
}
