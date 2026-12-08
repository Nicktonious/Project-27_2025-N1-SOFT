import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ZodError } from 'zod';
import type * as SpiralFixtureType from '#js/srvSpiralSection/test/fixtures/spiralSection.fixture.js';

import { createApiServer } from '../server/js/apiServer.js';
import { HMI_PRESETS } from '../server/js/presets.js';
import { ScenarioRunner } from '../server/js/ScenarioRunner.js';
import { API_ROUTES, type RunStatusResponse, type StartRunResponse } from '../shared/api.contract.js';
import { parseScenario } from '../shared/scenario.schema.js';

const { createSpiralMachineConfig } = require(
    '#js/srvSpiralSection/test/fixtures/spiralSection.fixture.js'
) as typeof SpiralFixtureType;

describe('HMI JSON-диспетчер сценариев (ScenarioSchema, FaultDispatcher, ScenarioRunner)', () => {
    const baseConfig = createSpiralMachineConfig({ id: '1', rows: 8, cols: 12, powerBus: 'BUS-1' });

    it('parseScenario выбрасывает ZodError на некорректные координаты и правила аварий', () => {
        assert.throws(
            () =>
                parseScenario({
                    machineConfig: baseConfig,
                    sectionId: '1',
                    order: {
                        command: 'GetItem',
                        cells: [{ row: 9, column: 0, quantity: 1 }],
                    },
                    faults: [
                        {
                            id: '',
                            when: { type: 'afterMs', ms: -10 },
                            action: { type: 'injectChannel', channel: 'Door.Sensor', value: 0 },
                        },
                    ],
                }),
            ZodError
        );
    });

    it('выполняет пресет test1_1 (штатная выдача 4 ячеек) и возвращает ответы OK', async () => {
        const runner = new ScenarioRunner();
        const events: string[] = [];
        runner.on('timeline', (ev: { kind: string }) => events.push(ev.kind));

        const report = await runner.run(HMI_PRESETS.test1_1, { config: baseConfig });

        assert.equal(report.aborted, false);
        assert.equal(report.timedOut, false);
        assert.equal(report.responses.length, 4);
        assert.ok(report.responses.every((r) => r.Response.Result === 'OK'));
        assert.ok(events.includes('lifecycle'));
        assert.ok(events.includes('response'));
    });

    it('отклоняет транзакцию при открытой двери до старта (atStart Door.Sensor = 0)', async () => {
        const runner = new ScenarioRunner();
        const report = await runner.run(
            {
                name: 'Открытая дверь со старта',
                sectionId: '1',
                order: { command: 'GetItem', cells: [{ row: 1, column: 0, quantity: 1 }] },
                faults: [
                    {
                        id: 'door-open-at-start',
                        mode: 'atStart',
                        action: { type: 'injectChannel', channel: 'Door.Sensor', value: 0 },
                    },
                ],
                timeoutMs: 5000,
            },
            { config: baseConfig }
        );
        const firstSection = report.states.Sections[0] as { ID?: string };

        assert.equal(report.states.Global.Name, 'TestMachine');
        assert.equal(firstSection.ID, '1');
        assert.equal(report.triggeredFaults[0].id, 'door-open-at-start');
        assert.ok(report.responses.some((r) => r.Response.Result === 'FAIL'));
    });

    it('выполняет пресет test4_1 (открытие двери при движении лифта)', async () => {
        const runner = new ScenarioRunner();
        const report = await runner.run(HMI_PRESETS.test4_1, { config: baseConfig });

        assert.equal(report.triggeredFaults.length, 1);
        assert.equal(report.triggeredFaults[0].id, 'open-door-during-lift');
        assert.equal(report.triggeredFaults[0].actionType, 'injectChannel');
        assert.ok(report.responses.some((r) => r.Response.Result === 'FAIL'));
    });

    it('обрабатывает silentAck матрицы (таймаут драйвера — без ложного OK)', async () => {
        const runner = new ScenarioRunner();
        const report = await runner.run(
            {
                name: 'Таймаут матрицы',
                sectionId: '1',
                order: { command: 'GetItem', cells: [{ row: 2, column: 2, quantity: 1 }] },
                faults: [
                    {
                        id: 'silent-ack-at-start',
                        mode: 'atStart',
                        action: { type: 'patchEmulator', patch: { silentAck: true } },
                    },
                ],
                timeoutMs: 8000,
            },
            { config: baseConfig }
        );

        assert.equal(report.responses.some((r) => r.Response.Result === 'OK'), false);
        assert.ok(report.timeline.some((e) => e.message.includes('"code":14')));
    });

    it('поддерживает триггер afterMs, patchStates и принудительное прерывание runner.abort()', async () => {
        const runner = new ScenarioRunner();
        const runPromise = runner.run(
            {
                name: 'Тест abort',
                sectionId: '1',
                order: {
                    command: 'GetItem',
                    cells: [{ row: 3, column: 1, quantity: 1 }],
                },
                faults: [
                    {
                        id: 'bus-drop',
                        when: { type: 'afterMs', ms: 40 },
                        action: { type: 'patchStates', patch: { Sections: { 0: { Door: 'OPEN' } } } },
                    },
                ],
                timeoutMs: 5000,
            },
            { config: baseConfig }
        );

        setTimeout(() => {
            runner.abort();
        }, 220);

        const report = await runPromise;
        assert.equal(report.aborted, true);
        assert.ok(report.triggeredFaults.some((f) => f.id === 'bus-drop'));
        assert.equal(report.states.Sections[0].Door, 'OPEN');
    });

    it('Fastify API запускает прогон (POST /api/runs), отдаёт статус и прерывает (POST /api/runs/:id/abort)', async () => {
        const app = createApiServer();
        try {
            const startRes = await app.inject({
                method: 'POST',
                url: API_ROUTES.runs,
                payload: {
                    scenario: { ...HMI_PRESETS.test1_1, machineConfig: baseConfig },
                },
            });
            assert.equal(startRes.statusCode, 202);
            const { runId, status } = startRes.json() as StartRunResponse;
            assert.ok(runId);
            assert.equal(status, 'RUNNING');

            const abortRes = await app.inject({
                method: 'POST',
                url: API_ROUTES.runAbortUrl(runId),
            });
            assert.equal(abortRes.statusCode, 200);

            await new Promise((r) => setTimeout(r, 150));
            const statusRes = await app.inject({
                method: 'GET',
                url: API_ROUTES.runByIdUrl(runId),
            });
            assert.equal(statusRes.statusCode, 200);
            const finalBody = statusRes.json() as RunStatusResponse;
            assert.equal(finalBody.status, 'ABORTED');
            assert.equal(finalBody.report?.aborted, true);
        } finally {
            await app.close();
        }
    });
});
