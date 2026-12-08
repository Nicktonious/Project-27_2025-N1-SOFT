import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import {
    API_ROUTES,
    type AbortRunResponse,
    type InitStatesRequest,
    type InitStatesResponse,
    type StartRunRequest,
} from '../../shared/api.contract.js';
import { HMI_PRESETS } from './presets.js';
import { createStatesController } from './runContext.js';
import { RunManager } from './RunManager.js';
import { streamRunEvents } from './sseStream.js';

export function createApiServer(): FastifyInstance {
    const app = Fastify({ logger: false });
    const runManager = new RunManager();

    app.get(API_ROUTES.presets, async () => HMI_PRESETS);

    app.post<{ Body: Partial<InitStatesRequest> }>(API_ROUTES.statesInit, async (request, reply) => {
        const machineConfig = request.body?.machineConfig;
        if (!machineConfig || typeof machineConfig !== 'object') {
            return reply.code(400).send({ error: 'Ожидается объект { machineConfig }' });
        }
        try {
            const controller = createStatesController(machineConfig);
            const response: InitStatesResponse = {
                states: JSON.parse(JSON.stringify(controller.Machine.States)),
            };
            return response;
        } catch (err) {
            return reply.code(400).send({
                error: err instanceof Error ? err.message : 'Ошибка инициализации StatesController',
            });
        }
    });

    app.post<{ Body: Partial<StartRunRequest> }>(API_ROUTES.runs, async (request, reply) => {
        const { scenario } = request.body ?? {};
        if (!scenario) {
            return reply.code(400).send({ error: 'Ожидается { scenario }' });
        }
        try {
            const record = runManager.startRun(scenario);
            return reply.code(202).send({ runId: record.runId, status: record.status });
        } catch (err) {
            return reply.code(400).send({
                error: err instanceof Error ? err.message : 'Ошибка запуска сценария',
            });
        }
    });

    app.post<{ Params: { runId: string } }>(API_ROUTES.runAbort, async (request, reply) => {
        const rec = runManager.getRecord(request.params.runId);
        if (!rec) return reply.code(404).send({ error: 'Прогон не найден' });
        const aborted = runManager.abortRun(request.params.runId);
        const response: AbortRunResponse = { runId: rec.runId, aborted, status: rec.status };
        return response;
    });

    app.get<{ Params: { runId: string } }>(API_ROUTES.runById, async (request, reply) => {
        const status = runManager.getStatus(request.params.runId);
        if (!status) return reply.code(404).send({ error: 'Прогон не найден' });
        return status;
    });

    app.get<{ Params: { runId: string } }>(API_ROUTES.runEvents, (request, reply) => {
        const rec = runManager.getRecord(request.params.runId);
        if (!rec) return reply.code(404).send({ error: 'Прогон не найден' });

        streamRunEvents(request, reply, rec, () => runManager.getStatus(rec.runId));
    });

    return app;
}

function resolvePort(): number {
    const envPath = resolve(dirname(fileURLToPath(import.meta.url)), '../../.env');
    if (existsSync(envPath)) {
        process.loadEnvFile(envPath);
    }
    const rawPort = process.env.PORT;
    const port = Number(rawPort);
    if (!rawPort || !Number.isInteger(port) || port <= 0) {
        throw new Error('Не задана корректная переменная окружения PORT (проверьте js/VMTestRunner/.env)');
    }
    return port;
}

const isMain = process.argv[1]?.endsWith('apiServer.ts') || process.argv[1]?.endsWith('apiServer.js');
if (isMain) {
    const port = resolvePort();
    createApiServer()
        .listen({ port, host: '0.0.0.0' })
        .then((address) => {
            console.log(`[VMTestRunner API] listening on ${address}`);
        })
        .catch((err) => {
            console.error(err);
            process.exit(1);
        });
}
