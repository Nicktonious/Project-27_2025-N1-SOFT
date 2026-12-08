import type { FastifyReply, FastifyRequest } from 'fastify';
import { SSE_EVENTS } from '../../shared/api.contract.js';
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
        sse.send(SSE_EVENTS.TIMELINE, ev);
    }
    for (const ev of rec.channelHistory) {
        sse.send(SSE_EVENTS.CHANNEL, ev);
    }

    if (rec.status !== 'RUNNING') {
        sse.send(SSE_EVENTS.DONE, getFinalStatus());
        sse.close();
        return;
    }

    const onTimeline = (ev: TimelineEvent) => sse.send(SSE_EVENTS.TIMELINE, ev);
    const onChannel = (ev: ChannelChangeEvent) => sse.send(SSE_EVENTS.CHANNEL, ev);
    const cleanup = () => {
        rec.emitter.off(SSE_EVENTS.TIMELINE, onTimeline);
        rec.emitter.off(SSE_EVENTS.CHANNEL, onChannel);
        rec.emitter.off(SSE_EVENTS.DONE, onDone);
    };
    const onDone = (status: unknown) => {
        cleanup();
        sse.send(SSE_EVENTS.DONE, status);
        sse.close();
    };

    rec.emitter.on(SSE_EVENTS.TIMELINE, onTimeline);
    rec.emitter.on(SSE_EVENTS.CHANNEL, onChannel);
    rec.emitter.on(SSE_EVENTS.DONE, onDone);
    request.raw.on('close', cleanup);
}
