import fs from 'node:fs';
import path from 'node:path';
import type { TestScenarioInput } from '../../shared/scenario.schema.js';

const PRESETS_PATH = path.resolve(__dirname, '../res/presets.json');

export const HMI_PRESETS: Record<string, TestScenarioInput> = JSON.parse(
    fs.readFileSync(PRESETS_PATH, 'utf8')
) as Record<string, TestScenarioInput>;
