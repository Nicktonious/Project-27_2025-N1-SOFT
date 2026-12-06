import type { SectionConfig } from '../../srvStatesController/ts/IMachineConfig.js';
import type { ScenarioReport, TestScenarioInput } from './scenario.schema.js';

export type SupportedSectionType = Extract<SectionConfig['Type'], 'SPIRAL' | 'POST'>;

export const SECTION_COMMANDS: Record<SupportedSectionType, ReadonlyArray<TestScenarioInput['order']['command']>> = {
    SPIRAL: ['GetItem', 'SetLiftLevel', 'RotateSpiral', 'OpenDeliveryBox'],
    POST: ['GetItem'],
};

export function isSupportedSectionType(type: unknown): type is SupportedSectionType {
    return type === 'SPIRAL' || type === 'POST';
}

export type RunStatus = 'IDLE' | 'RUNNING' | 'COMPLETED' | 'ABORTED' | 'TIMED_OUT' | 'ERROR';

export interface StartRunRequest {
    scenario: TestScenarioInput;
}

export interface StartRunResponse {
    runId: string;
    status: RunStatus;
}

export interface RunStatusResponse {
    runId: string;
    status: RunStatus;
    report: ScenarioReport | null;
    error?: string;
}

export interface ApiError {
    error: string;
    details?: unknown;
}
