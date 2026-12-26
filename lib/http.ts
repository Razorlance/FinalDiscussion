export class RequestError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export const noStore = { 'Cache-Control': 'no-store' };
export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: noStore });

export function checkHost(request: Request, mutating = false) {
  const host = request.headers.get('host');
  const configured = process.env.COUNCIL_ORIGIN ? new URL(process.env.COUNCIL_ORIGIN) : null;
  const loopback = /^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i;
  if (!host || (!loopback.test(host) && host !== configured?.host)) throw new RequestError('Недопустимый адрес приложения.', 403);
  const origin = request.headers.get('origin');
  if (!mutating) return;
  const hasAllowedOrigin = origin === configured?.origin ||
    (loopback.test(host) && (origin === `http://${host}` || origin === `https://${host}`));
  if (!hasAllowedOrigin || request.headers.get('sec-fetch-site') === 'cross-site') {
    throw new RequestError('Запрос должен исходить со страницы приложения.', 403);
  }
}

export async function limitedBody(request: Request, max: number) {
  if (Number(request.headers.get('content-length')) > max) throw new RequestError('Слишком большой запрос.', 413);
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError('Пустой запрос.');
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > max) {
        await reader.cancel().catch(() => {});
        throw new RequestError('Слишком большой запрос.', 413);
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return new Response(bytes, { headers: { 'Content-Type': request.headers.get('content-type') ?? '' } });
}

export function apiError(error: unknown) {
  return error instanceof RequestError ? json({ error: error.message }, error.status)
    : json({ error: 'Локальная ошибка приложения. Повторите попытку.' }, 500);
}
