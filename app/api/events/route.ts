import { wakeWorker } from '../../../lib/council';
import { apiError, checkHost, RequestError } from '../../../lib/http';
import { eventsAfter, getConversation, latestEvent } from '../../../lib/store';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  try {
    checkHost(request);
    const id = new URL(request.url).searchParams.get('conversation');
    if (!id || !getConversation(id)) throw new RequestError('Диалог не найден.', 404);
    wakeWorker();
    const latest = latestEvent(id);
    const header = request.headers.get('last-event-id');
    const replay = header && /^\d{1,16}$/.test(header);
    let cursor = replay ? Math.min(Number(header), latest) : latest;
    const encoder = new TextEncoder();
    let stop: () => void;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        if (request.signal.aborted) { controller.close(); return; }
        const send = (text: string) => controller.enqueue(encoder.encode(text));
        stop = () => {
          clearInterval(timer);
          request.signal.removeEventListener('abort', close);
        };
        const close = () => { stop(); controller.close(); };
        let heartbeat = Date.now();
        const tick = () => {
          if ((controller.desiredSize ?? 0) <= 0) return;
          try {
            if (!getConversation(id)) { send('event: change\ndata: {"kind":"deleted"}\n\n'); close(); return; }
            for (const event of eventsAfter(id, cursor)) {
              send(`id: ${event.id}\nevent: change\ndata: ${JSON.stringify({ kind: event.kind })}\n\n`);
              cursor = event.id;
            }
            if (Date.now() - heartbeat > 15_000) { send(': heartbeat\n\n'); heartbeat = Date.now(); }
          } catch { close(); }
        };
        const timer = setInterval(tick, 450);
        request.signal.addEventListener('abort', close, { once: true });
        send('retry: 1500\n\n');
        if (!replay) send(`id: ${cursor}\nevent: change\ndata: {"kind":"initial"}\n\n`);
      },
      cancel() { stop?.(); },
    });
    return new Response(stream, { headers: {
      'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-store, no-transform', 'X-Accel-Buffering': 'no',
    } });
  } catch (error) { return apiError(error); }
}
