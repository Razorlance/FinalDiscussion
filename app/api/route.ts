import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { briefSchema, countSchema, discussionLimit, isBalancedCouncil, modelSchema, personaEditSchema, settingsSchema, terminalStages, type Message, type Model, type Run, type Stage } from '../../lib/contracts';
import { interruptRun, wakeWorker } from '../../lib/council';
import { extractDocument } from '../../lib/documents';
import { apiError, checkHost, json, limitedBody, RequestError } from '../../lib/http';
import { availableModels } from '../../lib/models';
import * as store from '../../lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const id = z.uuid();
const scope = z.object({ conversationId: id });
const target = scope.extend({ runId: id });
const actions = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create') }),
  scope.extend({ action: z.literal('delete') }),
  scope.extend({ action: z.literal('rename'), title: z.string().trim().min(1).max(100) }),
  scope.extend({ action: z.literal('remove-attachment'), attachmentId: id }),
  scope.extend({ action: z.literal('start'), question: z.string().trim().min(1).max(8000), count: countSchema,
    settings: settingsSchema, materials: z.array(z.object({ attachmentId: id, label: z.string().min(1).max(300) })).max(150) }),
  target.extend({ action: z.literal('secretary-clarify'), answers: z.string().trim().min(1).max(2500) }),
  target.extend({ action: z.literal('approve-brief'), brief: briefSchema, omittedMaterials: z.array(z.number().int().min(0)).max(150).optional() }),
  target.extend({ action: z.literal('start-council'), assignments: z.record(z.string(), modelSchema),
    edits: z.record(z.string(), personaEditSchema).optional(), acceptImbalance: z.boolean().optional() }),
  target.extend({ action: z.literal('clarify'), answers: z.string().trim().max(2500) }),
  target.extend({ action: z.literal('discuss'), text: z.string().trim().min(1).max(2500), recipientId: z.string().max(64).optional() }),
  target.extend({ action: z.literal('vote-now') }),
  target.extend({ action: z.literal('retry') }),
  target.extend({ action: z.literal('cancel') }),
]);
const FILE_LIMIT = 10 * 1024 * 1024;
const MATERIAL_LIMIT = 24_000;

function validateModels(models: Model[]) {
  const ready = availableModels();
  if (models.some(model => !ready.some(item => item.provider === model.provider && item.model === model.model))) {
    throw new RequestError('Выбранная модель не настроена на сервере.', 409);
  }
}

function expectStage(run: Run, stage: Stage) {
  if (run.stage !== stage) throw new RequestError('Действие недоступно на текущем этапе. Обновите данные.', 409);
}

function userMessage(text: string, stage: Stage, version: number): Omit<Message, 'id' | 'at'> {
  return { author: 'user', text, stage, version };
}

export async function GET(request: Request) {
  try {
    checkHost(request);
    wakeWorker();
    const conversation = new URL(request.url).searchParams.get('conversation');
    if (conversation === null) return json({ conversations: store.listConversations(), models: availableModels() });
    const entry = store.getConversation(conversation);
    return entry ? json({ ...entry, runs: store.listRuns(entry.id), attachments: store.listAttachments(entry.id) })
      : json({ error: 'Диалог не найден.' }, 404);
  } catch (error) { return apiError(error); }
}

export async function POST(request: Request) {
  try {
    checkHost(request, true);
    const type = request.headers.get('content-type') ?? '';
    if (type.startsWith('multipart/form-data;')) {
      const body = await limitedBody(request, FILE_LIMIT + 64 * 1024);
      const form = await body.formData().catch(() => { throw new RequestError('Некорректная форма загрузки.'); });
      const parsed = id.safeParse(form.get('conversationId'));
      const file = form.get('file');
      if (!parsed.success || !(file instanceof File)) throw new RequestError('Укажите диалог и файл.');
      if (!store.getConversation(parsed.data)) throw new RequestError('Диалог не найден.', 404);
      if (file.size === 0 || file.size > FILE_LIMIT) throw new RequestError('Файл должен быть непустым и не больше 10 МБ.', 413);
      const name = file.name.split(/[\\/]/).at(-1)?.replace(/[\x00-\x1f\x7f]/g, '') ?? '';
      if (!name || name.length > 240) throw new RequestError('Недопустимое имя файла.');
      const bytes = Buffer.from(await file.arrayBuffer());
      const extracted = await extractDocument(name, bytes).catch(error => {
        throw new RequestError(error instanceof Error ? error.message : 'Не удалось прочитать документ.', 422);
      });
      if (!store.getConversation(parsed.data)) throw new RequestError('Диалог не найден.', 404);
      if (store.listAttachments(parsed.data).length >= 20) throw new RequestError('В диалоге уже есть 20 файлов.', 409);
      const attachment = { id: randomUUID(), name, size: bytes.length, fragments: extracted.fragments, truncated: extracted.truncated };
      store.saveAttachment(parsed.data, attachment, bytes);
      return json(attachment, 201);
    }
    if (!type.startsWith('application/json')) throw new RequestError('Ожидался JSON или файл.', 415);
    const body = await limitedBody(request, 512 * 1024);
    const parsed = actions.safeParse(await body.json().catch(() => null));
    if (!parsed.success) throw new RequestError('Проверьте поля запроса: текст, длину и выбранные параметры.');
    const input = parsed.data;
    if (input.action === 'create') return json({ id: store.createConversation() }, 201);
    const conversation = store.getConversation(input.conversationId);
    if (!conversation) throw new RequestError('Диалог не найден.', 404);
    const conversationId = conversation.id;

    if (input.action === 'delete') {
      const run = store.activeRun(conversationId);
      if (run) interruptRun(run.id);
      store.deleteConversation(conversationId);
    } else if (input.action === 'rename') {
      store.renameConversation(conversationId, input.title);
    } else if (input.action === 'remove-attachment') {
      if (store.listRuns(conversationId).some(run => run.attachmentIds.includes(input.attachmentId))) {
        throw new RequestError('Файл входит в сохранённое досье. Чтобы удалить все его копии, удалите диалог.', 409);
      }
      store.removeAttachment(conversationId, input.attachmentId);
    } else if (input.action === 'start') {
      if (store.activeRun(conversationId)) throw new RequestError('Сначала завершите или остановите текущий вопрос.', 409);
      validateModels(Object.values(input.settings));
      const files = new Map(store.listAttachments(conversationId).map(file => [file.id, file]));
      const attachmentIds = [...new Set(input.materials.map(material => material.attachmentId))];
      if (attachmentIds.length > 5) throw new RequestError('За один запуск можно включить не более пяти файлов.');
      const seen = new Set<string>();
      const materials = input.materials.map(({ attachmentId, label }) => {
        const file = files.get(attachmentId);
        const fragment = file?.fragments.find(item => item.label === label);
        const key = `${attachmentId}:${label}`;
        if (!file || !fragment || seen.has(key)) throw new RequestError('Выбран неизвестный или повторяющийся фрагмент.');
        seen.add(key);
        return { filename: file.name, label, text: fragment.text };
      });
      if (materials.reduce((size, item) => size + item.text.length, 0) > MATERIAL_LIMIT) {
        throw new RequestError('Вложения превышают 24 000 символов. Уберите часть фрагментов.');
      }
      const run: Run = {
        id: randomUUID(), conversationId, stage: 'secretarial', version: 1, question: input.question, attachmentIds,
        materials, brief: null, count: input.count, settings: input.settings, personas: [], messages: [], clarifications: [],
        clarificationUsed: false, unresolved: [], candidates: [], rounds: [], result: null, error: null, resumeStage: null,
      };
      store.createRun(run, userMessage(run.question, 'secretarial', 1));
      wakeWorker();
      return json({ id: run.id }, 201);
    } else {
      const run = store.getRun(input.runId);
      if (run?.conversationId !== conversationId) throw new RequestError('Запуск не найден.', 404);
      switch (input.action) {
        case 'secretary-clarify': {
          expectStage(run, 'review');
          if (!run.brief?.questions.length || run.messages.some(message => message.stage === 'review' && message.author === 'user')) {
            throw new RequestError('Секретарь не ждёт уточнений. Необходимые детали можно внести в бриф.', 409);
          }
          validateModels([run.settings.secretary]);
          const version = run.version + 1;
          store.commitStage(run.id, { stage: 'secretarial', version }, [userMessage(input.answers, 'review', version)]);
          break;
        }
        case 'approve-brief': {
          expectStage(run, 'review');
          validateModels([run.settings.arbiter]);
          const omitted = new Set(input.omittedMaterials);
          if ([...omitted].some(index => index >= run.materials.length)) throw new RequestError('Выбран неизвестный фрагмент.');
          store.updateRun(run.id, { stage: 'forming', materials: run.materials.filter((_, index) => !omitted.has(index)),
            brief: { ...input.brief, urgent: input.brief.urgent || !!run.brief?.urgent } });
          break;
        }
        case 'start-council': {
          expectStage(run, 'roster');
          const ids = new Set(run.personas.map(({ id }) => id));
          const assignments = new Map(Object.entries(input.assignments));
          const edits = new Map(Object.entries(input.edits ?? {}));
          if ([...assignments.keys(), ...edits.keys()].some(key => !ids.has(key))) {
            throw new RequestError('Неизвестный участник совета.');
          }
          const personas = run.personas.map(persona => ({ ...persona, ...edits.get(persona.id),
            model: assignments.get(persona.id) ?? persona.model }));
          if (!isBalancedCouncil(personas) && input.acceptImbalance !== true) {
            throw new RequestError('Состав несбалансирован. Подтвердите запуск с этим распределением позиций.', 409);
          }
          validateModels([run.settings.arbiter, ...personas.map(persona => persona.model)]);
          store.updateRun(run.id, { stage: 'opinion', personas });
          break;
        }
        case 'clarify': {
          expectStage(run, 'clarification');
          if (!input.answers) {
            store.updateRun(run.id, { stage: 'discussion', unresolved: [...run.unresolved, ...run.clarifications], clarifications: [] });
          } else if (run.brief) {
            const version = run.version + 1;
            store.commitStage(run.id, { stage: 'opinion', version, clarifications: [],
              brief: { ...run.brief, facts: [...run.brief.facts, input.answers] } }, [userMessage(input.answers, 'clarification', version)]);
          }
          break;
        }
        case 'discuss': {
          expectStage(run, 'discussion');
          if (run.messages.filter(message => message.stage === 'discussion' && message.author === 'user').length >= discussionLimit) {
            throw new RequestError('Достигнут лимит комментариев. Можно перейти к голосованию.', 409);
          }
          const recipients = input.recipientId ? run.personas.filter(persona => persona.id === input.recipientId) : run.personas;
          if (!recipients.length) throw new RequestError('Участник не найден.');
          validateModels(recipients.map(persona => persona.model));
          store.commitStage(run.id, { stage: 'reply' }, [{ ...userMessage(input.text, 'discussion', run.version), recipientId: input.recipientId }], 'message');
          break;
        }
        case 'vote-now':
          expectStage(run, 'discussion');
          store.updateRun(run.id, { stage: 'ballot' });
          break;
        case 'retry':
          expectStage(run, 'paused');
          if (!run.resumeStage) throw new RequestError('Нет этапа для повтора.', 409);
          store.updateRun(run.id, { stage: run.resumeStage, error: null, resumeStage: null });
          break;
        case 'cancel':
          if (terminalStages.includes(run.stage)) throw new RequestError('Запуск уже завершён.', 409);
          interruptRun(run.id);
          store.updateRun(run.id, { stage: 'cancelled', error: null, resumeStage: null });
          break;
      }
      wakeWorker();
    }
    return json({ ok: true });
  } catch (error) { return apiError(error); }
}
