import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { MachineConfig } from '#js/srvStatesController/ts/IMachineConfig.ts';

import { HMI_PRESETS } from '../../js/presets.js';
import { ScenarioRunner } from '../../js/ScenarioRunner.js';
import type { TestScenarioInput } from '../../../shared/scenario.schema.js';

function createPostomatMachineConfig({ id = '2', rows = 4, cols = 4, powerBus = 'BUS-1' } = {}): MachineConfig {
    const rowChannels = Array.from({ length: rows }, (_, r) => `post-row-${r}`);
    const colChannels = Array.from({ length: cols }, (_, c) => `post-col-${c}`);
    const tamperChannels = Array.from({ length: rows * cols }, (_, i) => `post-tamper-${i}`);

    return {
        Global: { ID: 'VM-POST-TEST', Model: 'Postomat-Test', StartDate: '2026-11-23' },
        Monitoring: { IntervalSec: 60 },
        Power: {
            Bus: [{ ID: powerBus, Voltage: 12, VoltageMin: 10, VoltageMax: 14, CurrentMax: 10 }],
            PSU: [],
            UPS: [],
        },
        Sections: [
            {
                ID: id,
                Name: `Postomat-${id}`,
                Type: 'POST',
                Rows: rows,
                Cols: cols,
                PowerBus: powerBus,
                IOList: [],
                Channels: {
                    Storage: {
                        Rows: rowChannels,
                        Cols: colChannels,
                        Tamper: tamperChannels,
                    },
                    Power: {
                        Current: 'post-curr',
                        Voltage: 'post-volt',
                    },
                    Led: {
                        Ctrl: 'post-led',
                    },
                },
            } as unknown as MachineConfig['Sections'][number],
        ],
    } as unknown as MachineConfig;
}

function resolvePostomatChannel(config: MachineConfig, pathOrName: string): string {
    const postSection = config.Sections.find((s) => s.Type === 'POST') ?? config.Sections[0];
    const ch = postSection.Channels as unknown as Record<string, Record<string, unknown>>;
    if (pathOrName.startsWith('Storage.Tamper.')) {
        const idx = Number(pathOrName.split('.')[2]);
        const tampers = ch.Storage?.Tamper as string[] | undefined;
        return tampers?.[idx] ?? pathOrName;
    }
    return pathOrName;
}

function withPostomatConfig(preset: TestScenarioInput, config: MachineConfig): TestScenarioInput {
    return {
        ...preset,
        machineConfig: config as unknown as Record<string, unknown>,
        faults: preset.faults?.map((rule) => ({
            ...rule,
            action:
                rule.action.type === 'injectChannel'
                    ? { ...rule.action, channel: resolvePostomatChannel(config, rule.action.channel) }
                    : rule.action,
        })),
    };
}

interface PostomatPresetCase {
    key: string;
    expectedResults: Array<'OK' | 'FAIL'>;
}

const POSTOMAT_CASES: PostomatPresetCase[] = [
    { key: 'cell_test1_1', expectedResults: ['OK', 'OK'] },
    { key: 'cell_test2_1', expectedResults: ['OK', 'FAIL'] },
    { key: 'cell_test3_2', expectedResults: ['OK', 'FAIL'] },
];

describe('Пресеты постаматной секции (POST) через ScenarioRunner', () => {
    const baseConfig = createPostomatMachineConfig({ id: '1', rows: 10, cols: 5, powerBus: 'BUS-4' });

    for (const tc of POSTOMAT_CASES) {
        const preset = HMI_PRESETS[tc.key];

        it(`${tc.key}: ${preset.name}`, async () => {
            const runner = new ScenarioRunner();
            const report = await runner.run(withPostomatConfig(preset, baseConfig));

            assert.equal(report.aborted, false);
            assert.equal(report.timedOut, false);
            assert.deepEqual(
                report.responses.map((r) => r.Response.Result),
                tc.expectedResults
            );
        });
    }

    const examplePath = path.resolve('res/DigitalTwin_Spec/Appendix/MachineConfig.example.json');
    const exampleConfig = JSON.parse(fs.readFileSync(examplePath, 'utf8')) as MachineConfig;

    for (const tc of POSTOMAT_CASES) {
        const preset = HMI_PRESETS[tc.key];

        it(`${tc.key} (MachineConfig.example.json): ${preset.name}`, async () => {
            const runner = new ScenarioRunner();
            const report = await runner.run(withPostomatConfig(preset, exampleConfig));

            assert.equal(report.aborted, false);
            assert.equal(report.timedOut, false);
            assert.deepEqual(
                report.responses.map((r) => r.Response.Result),
                tc.expectedResults
            );
        });
    }
});
