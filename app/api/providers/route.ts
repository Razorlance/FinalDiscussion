import { apiError, checkHost, json, limitedBody, RequestError } from '../../../lib/http';
import { getProviderKey, listProviderStatuses, providerActionSchema, updateProviderSettings } from '../../../lib/provider-settings';
import { ModelError, probeModel } from '../../../lib/models';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  try {
    checkHost(request);
    return json({ providers: listProviderStatuses() });
  } catch (error) { return apiError(error); }
}

export async function POST(request: Request) {
  try {
    checkHost(request, true);
    if (!request.headers.get('content-type')?.startsWith('application/json')) throw new RequestError('Ожидался JSON.', 415);
    const body = await limitedBody(request, 16 * 1024);
    const parsed = providerActionSchema.safeParse(await body.json().catch(() => null));
    if (!parsed.success) throw new RequestError('Укажите от 1 до 30 корректных ID моделей и проверьте формат ключа.');
    const input = parsed.data;
    if (input.action === 'save') {
      const { provider, models } = input;
      const key = input.key ?? getProviderKey(provider);
      if (!key) throw new RequestError('Введите API-ключ для проверки.');
      const timeout = AbortSignal.timeout(45_000);
      const signal = AbortSignal.any([request.signal, timeout]);
      for (let offset = 0; offset < models.length; offset += 3) {
        await Promise.all(models.slice(offset, offset + 3).map(async model => {
          try {
            await probeModel({ provider, model }, key, signal);
          } catch (error) {
            const status = error instanceof ModelError ? error.status : undefined;
            const reason = timeout.aborted ? 'истекло время проверки'
              : status === 401 ? 'провайдер не принял API-ключ'
              : status === 402 ? 'проверьте баланс аккаунта'
              : status === 403 ? 'нет доступа к модели'
              : status === 404 ? 'модель не найдена или недоступна'
              : status === 429 ? 'достигнут лимит запросов или квоты'
              : status === 400 ? 'провайдер отклонил запрос; проверьте ID модели и поддержку формата ответа'
              : status ? `провайдер вернул HTTP ${status}`
              : 'нет корректного ответа на тестовый JSON-запрос';
            throw new RequestError(`Модель ${model}: ${reason}. Настройки не сохранены.`, 422);
          }
        }));
      }
      if (signal.aborted) throw new RequestError('Проверка прервана. Настройки не сохранены.', 422);
      if (!input.key && getProviderKey(provider) !== key) throw new RequestError('Ключ изменился во время проверки. Повторите сохранение.', 409);
    }
    return json({ providers: updateProviderSettings(input) });
  } catch (error) { return apiError(error); }
}
