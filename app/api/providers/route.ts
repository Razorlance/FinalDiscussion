import { apiError, checkHost, json, limitedBody, RequestError } from '../../../lib/http';
import { listProviderStatuses, providerActionSchema, updateProviderSettings } from '../../../lib/provider-settings';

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
    return json({ providers: updateProviderSettings(parsed.data) });
  } catch (error) { return apiError(error); }
}
