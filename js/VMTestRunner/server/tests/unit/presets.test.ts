import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type * as SpiralFixtureType from '#js/srvSpiralSection/test/fixtures/spiralSection.fixture.js';

import { HMI_PRESETS } from '../../js/presets.js';
import { ScenarioRunner } from '../../js/ScenarioRunner.js';

const { createSpiralMachineConfig } = require(
    '#js/srvSpiralSection/test/fixtures/spiralSection.fixture.js'
) as typeof SpiralFixtureType;

interface PresetCase {
    key: string;
    expectedResults: Array<'OK' | 'FAIL'>;
}

const PRESET_CASES: PresetCase[] = [
    { key: 'test1_1', expectedResults: ['OK', 'OK', 'OK', 'OK'] },
    { key: 'test1_2', expectedResults: ['OK', 'OK', 'OK', 'OK'] },
    { key: 'test2_1', expectedResults: ['OK', 'FAIL', 'FAIL'] },
    { key: 'test2_2', expectedResults: ['FAIL', 'FAIL'] },
    { key: 'test3_1', expectedResults: ['FAIL', 'FAIL', 'FAIL', 'FAIL'] },
    { key: 'test3_2', expectedResults: ['OK', 'FAIL', 'FAIL'] },
    { key: 'test4_1', expectedResults: ['FAIL', 'FAIL', 'FAIL'] },
    { key: 'test4_2', expectedResults: ['FAIL', 'FAIL', 'FAIL'] },
];

describe('Пресеты демонстрации спиральной секции (_Тесты спиральной секции к демонстрации_02.md)', () => {
    const baseConfig = createSpiralMachineConfig({ id: '0', rows: 8, cols: 12, powerBus: 'BUS-1' });

    for (const tc of PRESET_CASES) {
        const preset = HMI_PRESETS[tc.key];

        it(`${tc.key}: ${preset.name}`, async () => {
            const runner = new ScenarioRunner();
            const report = await runner.run(preset, { config: baseConfig });

            assert.equal(report.aborted, false);
            assert.equal(report.timedOut, false);
            assert.deepEqual(
                report.responses.map((r) => r.Response.Result),
                tc.expectedResults
            );
        });
    }
});
