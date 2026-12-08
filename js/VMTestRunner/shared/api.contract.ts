import type { GlobalStates } from '../../srvStatesController/ts/IGlobalStates.js';
import type { MachineConfig, SectionConfig } from '../../srvStatesController/ts/IMachineConfig.js';
import type { ScenarioReport, TestScenarioInput } from './scenario.schema.js';

export const API_PREFIX = '/api' as const;

export const API_ROUTES = {
    presets: `${API_PREFIX}/presets`,
    statesInit: `${API_PREFIX}/states/init`,
    runs: `${API_PREFIX}/runs`,
    runById: `${API_PREFIX}/runs/:runId`,
    runAbort: `${API_PREFIX}/runs/:runId/abort`,
    runEvents: `${API_PREFIX}/runs/:runId/events`,
    runByIdUrl: (runId: string) => `${API_PREFIX}/runs/${runId}`,
    runAbortUrl: (runId: string) => `${API_PREFIX}/runs/${runId}/abort`,
    runEventsUrl: (runId: string) => `${API_PREFIX}/runs/${runId}/events`,
} as const;

export const SSE_EVENTS = {
    TIMELINE: 'timeline',
    CHANNEL: 'channel',
    DONE: 'done',
} as const;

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

export type PresetsResponse = Record<string, TestScenarioInput>;

export interface InitStatesRequest {
    machineConfig: MachineConfig;
}

export interface InitStatesResponse {
    states: GlobalStates;
}

export interface AbortRunResponse {
    runId: string;
    aborted: boolean;
    status: RunStatus;
}
