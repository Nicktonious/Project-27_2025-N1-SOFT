import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ChannelChangeEvent, TimelineEvent } from '../../shared/scenario.schema.js';
import type { RunRecord } from './RunManager.js';

interface SseWriter {
    send: (event: string, data: unknown) => void;
    close: () => void;
}

/**
 * Инициализирует SSE-соединение поверх Fastify reply и возвращает простые методы send/close.
 */
function openSseWriter(reply: FastifyReply): SseWriter {
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
    });

    return {
        send: (event, data) => raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
        close: () => raw.end(),
    };
}

/**
 * Стримит события прогона (историю timeline, live-события и финальный done) в SSE-ответ.
 */
export function streamRunEvents(
    request: FastifyRequest,
    reply: FastifyReply,
    rec: RunRecord,
    getFinalStatus: () => unknown
): void {
    const sse = openSseWriter(reply);

    for (const ev of rec.timeline) {
        sse.send('timeline', ev);
    }
    for (const ev of rec.channelHistory) {
        sse.send('channel', ev);
    }

    if (rec.status !== 'RUNNING') {
        sse.send('done', getFinalStatus());
        sse.close();
        return;
    }

    const onTimeline = (ev: TimelineEvent) => sse.send('timeline', ev);
    const onChannel = (ev: ChannelChangeEvent) => sse.send('channel', ev);
    const cleanup = () => {
        rec.emitter.off('timeline', onTimeline);
        rec.emitter.off('channel', onChannel);
        rec.emitter.off('done', onDone);
    };
    const onDone = (status: unknown) => {
        cleanup();
        sse.send('done', status);
        sse.close();
    };

    rec.emitter.on('timeline', onTimeline);
    rec.emitter.on('channel', onChannel);
    rec.emitter.on('done', onDone);
    request.raw.on('close', cleanup);
}
