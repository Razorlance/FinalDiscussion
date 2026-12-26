'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, CircleHelp, ClipboardList, LoaderCircle, MessageSquare, RotateCcw, Send, Square, UsersRound, Vote } from 'lucide-react';
import type { Brief, Model, Run, Stage } from '../lib/contracts';
import { discussionLimit, isBalancedCouncil } from '../lib/contracts';
import { MathPreview, MathText, RichText } from './math-text';
import { providerNames } from '../lib/providers';

export const stageName: Record<Stage, string> = {
  secretarial: 'Подготовка брифа', review: 'Проверка брифа', forming: 'Подбор состава', roster: 'Утверждение состава',
  opinion: 'Мнения участников', debate: 'Дискуссия', clarification: 'Уточнение совета', discussion: 'Ваш ход', reply: 'Совет отвечает', ballot: 'Голосование',
  summary: 'Подготовка решения', complete: 'Решение готово', paused: 'Приостановлено', cancelled: 'Отменено',
};

const phases = [
  { title: 'Бриф', stages: ['secretarial', 'review'] },
  { title: 'Состав', stages: ['forming', 'roster'] },
  { title: 'Дискуссия', stages: ['opinion', 'debate', 'clarification', 'discussion', 'reply'] },
  { title: 'Голосование', stages: ['ballot'] },
  { title: 'Решение', stages: ['summary', 'complete'] },
];

export function StageTrack({ run }: { run?: Run }) {
  const current = phases.findIndex(({ stages }) => stages.includes(run?.resumeStage ?? run?.stage ?? ''));
  return <ol className="track" aria-label="Этапы обсуждения">{phases.map(({ title }, index) => {
    const done = index < current || run?.stage === 'complete';
    return <li key={title} className={done ? 'done' : index === current ? 'current' : ''} aria-current={index === current ? 'step' : undefined}>
      <span className="track-number">{done ? <Check size={12} aria-label="Завершён" /> : String(index + 1).padStart(2, '0')}</span><span>{title}</span>
    </li>;
  })}</ol>;
}

export const modelKey = (model: Model) => `${model.provider}:${model.model}`;
export const modelName = (model: Model) => `${providerNames[model.provider]} / ${model.model}`;

export function ModelSelect({ label, model, models, onChange, disabled }: {
  label: string; model?: Model; models: Model[]; onChange: (model: Model) => void; disabled?: boolean;
}) {
  const options = model && !models.some((item) => modelKey(item) === modelKey(model)) ? [model, ...models] : models;
  return <label className="field"><span>{label}</span><select value={model ? modelKey(model) : ''} disabled={disabled || !models.length} onChange={(event) => {
    const selected = models.find((item) => modelKey(item) === event.target.value);
    if (selected) onChange(selected);
  }}>{!model && <option value="">{models.length ? 'Выберите модель' : 'Нет доступных моделей'}</option>}
    {options.map((item) => <option key={modelKey(item)} value={modelKey(item)} disabled={!models.some((entry) => modelKey(entry) === modelKey(item))}>{modelName(item)}</option>)}
  </select></label>;
}

export type Consent = {
  title: string; description: string; confirm: string; action: string; data?: Record<string, unknown>;
};

const briefFields = [
  ['goals', 'Цели'], ['options', 'Варианты'], ['pros', 'Преимущества'], ['cons', 'Недостатки'], ['concerns', 'Риски и опасения'],
  ['facts', 'Известные факты'], ['gaps', 'Пробелы в данных'], ['questions', 'Вопросы секретаря'],
] as const;
export const stanceName = { neutral: 'Независимая оценка', support: 'За исходный вариант', challenge: 'За альтернативу / против' };
export type DelegateEdit = { role: string; stance: Run['personas'][number]['stance']; position: string };
const working = new Set<Stage>(['secretarial', 'forming', 'opinion', 'debate', 'reply', 'ballot', 'summary']);

function BriefReview({ brief, busy, canClarify, request }: { brief: Brief; busy: boolean; canClarify: boolean; request: (consent: Consent) => void }) {
  const [question, setQuestion] = useState(brief.question);
  const [urgent, setUrgent] = useState(brief.urgent);
  const [fields, setFields] = useState(() => Object.fromEntries(briefFields.map(([key]) => [key, brief[key].join('\n')])));
  const [answers, setAnswers] = useState('');
  const editedBrief = () => {
    const edited = { ...brief, question: question.trim(), urgent };
    for (const [key] of briefFields) edited[key] = fields[key].split('\n').map((item) => item.trim()).filter(Boolean);
    return edited;
  };
  const limitsExceeded = briefFields.some(([key]) => {
    const lines = fields[key].split('\n').map((item) => item.trim()).filter(Boolean);
    return lines.length > (key === 'questions' ? 3 : 12) || lines.some((item) => item.length > 2500);
  });
  return <section className="sheet" aria-labelledby="brief-heading">
    <div className="sheet-title"><ClipboardList size={19} /><div><p className="eyebrow">01 / СЕКРЕТАРИАТ</p><h2 id="brief-heading">Бриф к обсуждению</h2></div></div>
    <p className="hint">Проверьте формулировки. Каждый новый пункт списка пишите с отдельной строки.</p>
    {canClarify && brief.questions.length > 0 && <div className="clarification">
      <h3>Секретарь просит уточнить</h3><ul>{brief.questions.map((item, i) => <li key={i}>{item}</li>)}</ul>
      <label className="field"><span>Ответы секретарю</span><textarea value={answers} maxLength={2500} onChange={(event) => setAnswers(event.target.value)} rows={3} /></label>
      <MathPreview text={answers} />
      <button className="button outline" disabled={busy || !answers.trim()} onClick={() => request({ title: 'Отправить ответы секретарю?', description: 'Ответы и контекст обсуждения будут переданы модели секретаря. Секретарь подготовит обновлённый бриф.', confirm: 'Подтвердить отправку', action: 'secretary-clarify', data: { answers: answers.trim() } })}>Отправить секретарю <ArrowRight size={15} /></button>
    </div>}
    <label className="field"><span>Вопрос в брифе</span><textarea value={question} rows={2} maxLength={8000} onChange={(event) => setQuestion(event.target.value)} /></label>
    <MathPreview text={question} />
    <div className="brief-grid">{briefFields.map(([key, label]) => <label className="field" key={key}><span>{label}</span><textarea rows={3} value={fields[key]} onChange={(event) => setFields({ ...fields, [key]: event.target.value })} /></label>)}</div>
    {limitsExceeded && <p className="warning" role="status">Допустимо до 12 пунктов на список (до 3 вопросов) и 2 500 символов на пункт.</p>}
    <div className="sheet-actions"><label className="check-line"><input type="checkbox" aria-describedby="urgent-explanation" checked={urgent} disabled={brief.urgent} onChange={(event) => setUrgent(event.target.checked)} /> Срочный вопрос</label>
      <button className="button primary" disabled={busy || !question.trim() || limitsExceeded} onClick={() => request({ title: 'Утвердить бриф?', description: 'Утверждённый бриф и включённые материалы будут переданы модели арбитра для подбора состава. Вы сможете проверить участников до начала дискуссии.', confirm: 'Подтвердить бриф', action: 'approve-brief', data: { brief: editedBrief() } })}>Утвердить бриф <ArrowRight size={16} /></button></div>
    <p className={urgent ? 'warning' : 'hint'} id="urgent-explanation">Срочный вопрос означает непосредственную угрозу жизни, здоровью или безопасности, а не просто близкий срок. При угрозе не ждите обсуждения: обратитесь в местные экстренные службы.</p>
  </section>;
}

function Roster({ run, models, busy, request }: { run: Run; models: Model[]; busy: boolean; request: (consent: Consent) => void }) {
  const [changes, setChanges] = useState<Record<string, Model>>({});
  const [overrides, setOverrides] = useState<Record<string, DelegateEdit>>({});
  const editable = run.stage === 'roster';
  const assignments = Object.fromEntries(run.personas.map((persona) => [persona.id, changes[persona.id] ?? persona.model]));
  const delegates = run.personas.map(persona => ({ ...persona, ...overrides[persona.id], position: overrides[persona.id]?.position ?? persona.position ?? '' }));
  const balanced = isBalancedCouncil(delegates);
  const half = (run.count - 1) / 2;
  const totals = (Object.keys(stanceName) as DelegateEdit['stance'][]).map(stance => delegates.filter(persona => persona.stance === stance).length);
  const edit = (id: string, changes: Partial<DelegateEdit>) => {
    const delegate = delegates.find(persona => persona.id === id);
    if (!delegate) return;
    const { role, stance, position } = delegate;
    setOverrides(previous => ({ ...previous, [id]: { role, stance, position, ...changes } }));
  };
  const showRoster = () => request({ title: balanced ? 'Созвать совет?' : 'Созвать совет со смещённым балансом?',
    description: balanced ? 'Утверждённый бриф и выбранные материалы будут доступны назначенным моделям. Делегаты начнут обсуждение.'
      : 'Одна сторона может получить преимущество или остаться без независимой оценки. Подтвердите, что хотите запустить обсуждение с таким составом.',
    confirm: balanced ? 'Подтвердить состав' : 'Подтвердить состав с перекосом', action: 'start-council',
    data: { assignments, edits: Object.fromEntries(delegates.map(({ id, role, stance, position }) => [id, { role, stance, position }])), acceptImbalance: !balanced } });
  return <section className={`sheet${editable ? ' editable-roster' : ''}`} aria-labelledby="roster-heading">
    <div className="sheet-title"><UsersRound size={19} /><div><p className="eyebrow">02 / СОСТАВ</p><h2 id="roster-heading">Делегаты совета</h2></div></div>
    {editable && <><p className="hint">Проверьте должности, конкретные позиции и модели. Позиция задаёт, какие аргументы делегат должен проверить, но не определяет его голос.</p>
      <p className={balanced ? 'hint roster-balance' : 'warning roster-balance'} role="status">{totals[1]} за исходный вариант · {totals[2]} за альтернативу / против · {totals[0]} независимых
        {!balanced && <strong>Возможен перекос. Для {run.count} участников рекомендуемый баланс: {half} / {half} / 1.</strong>}</p></>}
    <ul className="roster-list">{delegates.map((persona, index) => <li key={persona.id}>
      <span className={`avatar ${persona.stance}`} aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
      <div><h3>{persona.name}</h3>{!editable && <><p>{persona.role}</p><small>{stanceName[persona.stance]}</small>{persona.position && <p>{persona.position}</p>}</>}</div>
      {editable ? <div className="delegate-fields">
        <label className="field"><span>Должность</span><input aria-label={`Должность: ${persona.name}`} maxLength={240} value={persona.role} onChange={event => edit(persona.id, { role: event.target.value })} /></label>
        <label className="field"><span>Сторона</span><select aria-label={`Сторона: ${persona.name}`} value={persona.stance} onChange={event => edit(persona.id, { stance: event.target.value as DelegateEdit['stance'] })}>{(Object.entries(stanceName)).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="field"><span>Позиция по вопросу</span><textarea aria-label={`Позиция: ${persona.name}`} rows={2} maxLength={600} value={persona.position} onChange={event => edit(persona.id, { position: event.target.value })} placeholder="Какой вариант защищает и почему" /></label>
        <ModelSelect label={`Модель: ${persona.name}`} models={models} model={assignments[persona.id]} disabled={busy} onChange={(model) => setChanges({ ...changes, [persona.id]: model })} />
      </div> : <span className="model-stamp">{modelName(persona.model)}</span>}
    </li>)}</ul>
    {editable && <div className="sheet-actions end"><button className="button primary" disabled={busy || !delegates.length || delegates.some(persona => !persona.role.trim() || !persona.position.trim()) || Object.values(assignments).some((model) => !models.some((item) => modelKey(item) === modelKey(model)))} onClick={showRoster}>Созвать совет <ArrowRight size={16} /></button></div>}
  </section>;
}

function CouncilClarification({ run, busy, request }: { run: Run; busy: boolean; request: (consent: Consent) => void }) {
  const [answers, setAnswers] = useState('');
  return <section className="sheet" aria-labelledby="clarify-heading">
    <div className="sheet-title"><CircleHelp size={19} /><div><p className="eyebrow">03 / ДИСКУССИЯ</p><h2 id="clarify-heading">Совет просит уточнить</h2></div></div>
    <ul className="questions">{run.clarifications.map((question, index) => <li key={index}><MathText text={question} /></li>)}</ul>
    <label className="field"><span>Ответы совету</span><textarea value={answers} maxLength={2500} onChange={(event) => setAnswers(event.target.value)} rows={4} /></label>
    <MathPreview text={answers} hint />
    <div className="sheet-actions"><button className="button outline" disabled={busy} onClick={() => request({ title: 'Пропустить уточнение?', description: 'Вопросы останутся в протоколе как открытые. Вы сможете обсудить их в чате или запустить голосование.', confirm: 'Подтвердить пропуск', action: 'clarify', data: { answers: '' } })}>Пропустить уточнение</button>
      <button className="button primary" disabled={busy || !answers.trim()} onClick={() => request({ title: 'Отправить уточнение?', description: 'Ваши ответы будут переданы моделям и войдут в обновлённую версию брифа.', confirm: 'Подтвердить отправку', action: 'clarify', data: { answers: answers.trim() } })}>Отправить уточнение <ArrowRight size={16} /></button></div>
  </section>;
}

function DiscussionChat({ run, busy, request, send }: {
  run: Run; busy: boolean; request: (consent: Consent) => void; send: (text: string, recipientId?: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState('');
  const [recipient, setRecipient] = useState('');
  const feed = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const count = run.messages.length;
  useEffect(() => {
    const node = feed.current;
    if (node && follow.current) node.scrollTop = node.scrollHeight;
  }, [count]);
  const open = run.stage === 'discussion';
  const typing = ['opinion', 'debate', 'reply'].includes(run.stage);
  const active = open || typing || (run.stage === 'paused' && run.resumeStage === 'reply');
  const used = run.messages.filter(msg => msg.author === 'user' && msg.stage === 'discussion').length;
  const limit = used >= discussionLimit;
  const name = (id?: string) => run.personas.find(persona => persona.id === id)?.name;
  return <section className="sheet journal discussion-chat" aria-labelledby="journal-heading">
    <div className="sheet-title"><MessageSquare size={19} /><div><p className="eyebrow">03 / ДИСКУССИЯ</p><h2 id="journal-heading">Чат совета</h2></div></div>
    <ol ref={feed} className="chat-feed" role="log" aria-label="Реплики обсуждения" aria-live="polite" tabIndex={0} onScroll={event => {
      const node = event.currentTarget;
      follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 72;
    }}>{run.messages.map(message => {
      const speaker = run.personas.find(persona => persona.name === message.author);
      return <li key={message.id} data-stance={speaker?.stance} className={message.author === 'user' ? 'chat-bubble own' : 'chat-bubble'}>
        <div className="message-meta"><strong>{message.author === 'user' ? 'Вы' : message.author === 'Secretary' ? 'Секретарь' : message.author === 'Arbiter' ? 'Арбитр' : message.author}</strong>
          {speaker && <span className="stance-badge">{stanceName[speaker.stance]}</span>}
          {name(message.recipientId) && <span>Кому: {name(message.recipientId)}</span>}
          <span>{stageName[message.stage]}{message.version < run.version ? ` · Версия ${message.version}` : ''}</span>
          <time dateTime={message.at}>{new Intl.DateTimeFormat('ru-RU', { timeStyle: 'short' }).format(new Date(message.at))}</time></div>
        {speaker && <div className="speaker-position"><strong>{speaker.role}</strong>{speaker.position && <span><MathText text={speaker.position} /></span>}</div>}
        <RichText text={message.text} />
        <div className="chat-bubble-footer">{message.model && <small>{modelName(message.model)}</small>}
          {open && !limit && speaker && <button type="button" className="text-button" aria-label={`Ответить: ${speaker.name}`} onClick={() => { setRecipient(speaker.id); input.current?.focus(); }}>Ответить</button>}</div>
      </li>;
    })}</ol>
    {typing && <p className="hint chat-typing" role="status"><LoaderCircle className="spin" size={15} /> {run.stage === 'opinion' ? 'Участники готовят первые мнения.' : run.stage === 'debate' ? 'Участники отвечают друг другу.' : 'Совет готовит ответы на ваш комментарий.'} Реплики появляются по мере готовности.</p>}
    {active && <form className="chat-composer" onSubmit={async event => {
      event.preventDefault();
      if (!open || busy || limit || !draft.trim()) return;
      follow.current = true;
      if (await send(draft.trim(), recipient || undefined)) setDraft('');
    }}>
      {limit ? <p className="hint">Лимит комментариев достигнут. Можно начать голосование.</p> : <>
        <label className="field"><span>Кому ответить</span><select value={recipient} onChange={event => setRecipient(event.target.value)}><option value="">Всему совету</option>{run.personas.map(persona => <option key={persona.id} value={persona.id}>{persona.name}</option>)}</select></label>
         <label className="field"><span>Ваш комментарий</span><textarea ref={input} rows={3} maxLength={2500} value={draft} onChange={event => setDraft(event.target.value)} placeholder="Задайте вопрос, возразите или добавьте важный факт" /></label>
         <MathPreview text={draft} hint />
        <p className="hint">{open ? 'Отправленный текст увидят выбранные модели. Перед голосованием весь совет получит переписку.' : 'Черновик можно набрать сейчас. Отправка станет доступна после ответов совета.'}</p>
      </>}
      <div className="sheet-actions">
        {!limit && <button type="submit" className="button primary" disabled={!open || busy || !draft.trim()}><Send size={15} /> Отправить комментарий</button>}
        {open && <button type="button" className="button outline" disabled={busy} onClick={() => request({ title: 'Начать голосование?', description: `Совет учтёт переписку и проголосует. После этого новые комментарии в этом обсуждении не принимаются.${draft.trim() ? ' Неотправленный черновик не войдёт в обсуждение.' : ''}`, confirm: 'Подтвердить голосование', action: 'vote-now' })}><Vote size={16} /> Начать голосование</button>}
      </div>
    </form>}
  </section>;
}

function Ledger({ run }: { run: Run }) {
  const candidateName = (id: string) => run.candidates.find((item) => item.id === id)?.title ?? id;
  const personaName = (id: string) => run.personas.find((item) => item.id === id)?.name ?? id;
  const winner = run.result?.winnerId;
  return <section className="sheet ledger" aria-labelledby="ledger-heading">
    <div className="sheet-title"><Vote size={19} /><div><p className="eyebrow">04–05 / ПРОТОКОЛ</p><h2 id="ledger-heading">Голосование и решение</h2></div></div>
    {run.result && <div className="result"><p className="eyebrow">{winner ? 'РЕШЕНИЕ СОВЕТА' : 'БЕЗ ПОБЕДИТЕЛЯ'}</p><h3>{winner ? <MathText text={candidateName(winner)} /> : 'Большинство не достигнуто'}</h3><p className="hint">Порог принятия: {run.result.threshold}</p>{run.result.summary && <RichText text={run.result.summary} />}</div>}
    {run.unresolved.length > 0 && <div><h3>Открытые вопросы</h3><ul className="questions">{run.unresolved.map((item, index) => <li key={index}><MathText text={item} /></li>)}</ul></div>}
    {run.candidates.length > 0 && <ul className="candidate-list">{run.candidates.map((candidate, index) => <li key={candidate.id}><span className="eyebrow">{String(index + 1).padStart(2, '0')}</span><div><h3><MathText text={candidate.title} /></h3><p className="prose"><MathText text={candidate.description} /></p></div></li>)}</ul>}
    {run.rounds.map((round) => <details className="fold" key={round.number} open><summary>Раунд {round.number} <span>{round.votes.length} голосов</span></summary><div className="round-body">
      <dl className="totals">{round.candidateIds.map((id) => <div key={id}><dt><MathText text={candidateName(id)} /></dt><dd>{round.totals[id] ?? 0}</dd></div>)}</dl>
      <ul className="vote-list">{round.votes.map((vote) => <li key={vote.personaId}><strong>{personaName(vote.personaId)}</strong><span>{vote.choice ? <MathText text={candidateName(vote.choice)} /> : 'Воздержался'}</span>{vote.reason && <p className="prose"><MathText text={vote.reason} /></p>}</li>)}</ul>
    </div></details>)}
  </section>;
}

export function RunView({ run, models, busy, request: onRequest, send }: { run: Run; models: Model[]; busy: boolean; request: (consent: Consent) => void; send: (text: string, recipientId?: string) => Promise<boolean> }) {
  const stage = run.stage;
  const request = (consent: Consent) => onRequest({ ...consent, data: { ...consent.data, runId: run.id } });
  return <div className="run-view">
    <section className="run-heading" aria-labelledby="run-question">
      <p className="eyebrow"><span className="index-dot" /> ПОВЕСТКА СОВЕТА</p><h1 id="run-question"><MathText text={run.question} /></h1>
      <div className="run-meta"><span className="status-label" role="status">{working.has(stage) ? <LoaderCircle className="spin" size={15} /> : stage === 'complete' ? <Check size={15} /> : <span className="status-dot" />}{stageName[stage]}</span><span>Версия {run.version}</span><span>Участников: {run.count}</span></div>
    </section>
    {run.error && <p className="error" role="alert">{run.error}</p>}
    {stage === 'review' && run.brief && <BriefReview key={`${run.id}:${run.version}`} brief={run.brief} canClarify={!run.messages.some((message) => message.stage === 'review' && message.author === 'user')} busy={busy} request={request} />}
    {stage === 'roster' && <Roster key={`roster:${run.id}`} run={run} models={models} busy={busy} request={request} />}
    <DiscussionChat key={`chat:${run.id}`} run={run} busy={busy} request={request} send={send} />
    {stage === 'clarification' && <CouncilClarification key={`${run.id}:${run.version}`} run={run} busy={busy} request={request} />}
    {(run.result || run.candidates.length > 0 || run.rounds.length > 0 || run.unresolved.length > 0) && <Ledger run={run} />}
    {run.personas.length > 0 && stage !== 'roster' && <details className="fold"><summary>Состав совета <span>{run.personas.length}</span></summary><Roster run={run} models={models} busy={busy} request={request} /></details>}
    {run.brief && stage !== 'review' && <details className="fold"><summary>Бриф обсуждения <span>Версия {run.version}</span></summary><div className="round-body"><p className="prose"><MathText text={run.brief.question} /></p>{run.brief.urgent && <p className="status-label">Срочный вопрос</p>}{briefFields.map(([key, label]) => run.brief![key].length > 0 && <div key={key}><h3>{label}</h3><ul className="questions">{run.brief![key].map((item, index) => <li key={index}><MathText text={item} /></li>)}</ul></div>)}</div></details>}
    {stage !== 'complete' && stage !== 'cancelled' && <div className="process-controls">
      {stage === 'paused' && <button className="button outline" disabled={busy} onClick={() => request({ title: 'Повторить этап?', description: 'Система возобновит работу с последнего сохранённого этапа и при необходимости снова обратится к выбранным моделям.', confirm: 'Подтвердить повтор', action: 'retry' })}><RotateCcw size={15} /> Повторить этап</button>}
      <button className="button ghost" disabled={busy} onClick={() => request({ title: 'Отменить процесс?', description: 'Новые этапы не запустятся. Уже сохранённые материалы и протокол останутся в сессии.', confirm: 'Подтвердить отмену', action: 'cancel' })}><Square size={14} /> Отменить процесс</button>
    </div>}
  </div>;
}
