import Fastify, { type FastifyInstance } from 'fastify';
import type { MachineConfig } from '#js/srvStatesController/ts/IMachineConfig.ts';
import type { StartRunRequest } from '../../shared/api.contract.js';
import { HMI_PRESETS } from './presets.js';
import { createStatesController } from './runContext.js';
import { RunManager } from './RunManager.js';
import { streamRunEvents } from './sseStream.js';

const PORT = Number(process.env.PORT ?? 3001);

export function createApiServer(): FastifyInstance {
    const app = Fastify({ logger: false });
    const runManager = new RunManager();

    app.get('/api/presets', async () => HMI_PRESETS);

    app.post<{ Body: { machineConfig?: MachineConfig } }>('/api/states/init', async (request, reply) => {
        const machineConfig = request.body?.machineConfig;
        if (!machineConfig || typeof machineConfig !== 'object') {
            return reply.code(400).send({ error: 'Ожидается объект { machineConfig }' });
        }
        try {
            const controller = createStatesController(machineConfig);
            return { states: JSON.parse(JSON.stringify(controller.Machine.States)) };
        } catch (err) {
            return reply.code(400).send({
                error: err instanceof Error ? err.message : 'Ошибка инициализации StatesController',
            });
        }
    });

    app.post<{ Body: Partial<StartRunRequest> }>('/api/runs', async (request, reply) => {
        const { sectionType, scenario } = request.body ?? {};
        if (!sectionType || !scenario) {
            return reply.code(400).send({ error: 'Ожидается { sectionType, scenario }' });
        }
        try {
            const record = runManager.startRun(sectionType, scenario);
            return reply.code(202).send({ runId: record.runId, status: record.status });
        } catch (err) {
            return reply.code(400).send({
                error: err instanceof Error ? err.message : 'Ошибка запуска сценария',
            });
        }
    });

    app.post<{ Params: { runId: string } }>('/api/runs/:runId/abort', async (request, reply) => {
        const rec = runManager.getRecord(request.params.runId);
        if (!rec) return reply.code(404).send({ error: 'Прогон не найден' });
        const aborted = runManager.abortRun(request.params.runId);
        return { runId: rec.runId, aborted, status: rec.status };
    });

    app.get<{ Params: { runId: string } }>('/api/runs/:runId', async (request, reply) => {
        const status = runManager.getStatus(request.params.runId);
        if (!status) return reply.code(404).send({ error: 'Прогон не найден' });
        return status;
    });

    app.get<{ Params: { runId: string } }>('/api/runs/:runId/events', (request, reply) => {
        const rec = runManager.getRecord(request.params.runId);
        if (!rec) return reply.code(404).send({ error: 'Прогон не найден' });

        streamRunEvents(request, reply, rec, () => runManager.getStatus(rec.runId));
    });

    return app;
}

const isMain = process.argv[1]?.endsWith('apiServer.ts') || process.argv[1]?.endsWith('apiServer.js');
if (isMain) {
    createApiServer()
        .listen({ port: PORT, host: '0.0.0.0' })
        .then((address) => {
            console.log(`[VMTestRunner API] listening on ${address}`);
        })
        .catch((err) => {
            console.error(err);
            process.exit(1);
        });
}
