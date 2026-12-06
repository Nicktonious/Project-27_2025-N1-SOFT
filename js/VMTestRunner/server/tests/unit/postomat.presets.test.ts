import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { MachineConfig } from '#js/srvStatesController/ts/IMachineConfig.ts';

import { HMI_PRESETS } from '../../js/presets.js';
import { ScenarioRunner } from '../../js/ScenarioRunner.js';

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
    const examplePath = path.resolve('res/DigitalTwin_Spec/Appendix/MachineConfig.example.json');
    const exampleConfig = JSON.parse(fs.readFileSync(examplePath, 'utf8')) as MachineConfig;

    for (const tc of POSTOMAT_CASES) {
        const preset = HMI_PRESETS[tc.key];

        it(`${tc.key}: ${preset.name}`, async () => {
            const runner = new ScenarioRunner();
            const report = await runner.run(preset, { config: exampleConfig });

            assert.equal(report.aborted, false);
            assert.equal(report.timedOut, false);
            assert.deepEqual(
                report.responses.map((r) => r.Response.Result),
                tc.expectedResults
            );
        });
    }
});
