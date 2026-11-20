import type { MachineConfig } from '../../../srvStatesController/ts/IMachineConfig.ts';

export declare function createSpiralMachineConfig(opts?: {
    id?: string;
    rows?: number;
    cols?: number;
    powerBus?: string;
}): MachineConfig;

export declare function createInitialChannelsState(
    config: MachineConfig,
    overrides?: Record<string, unknown>,
): Record<string, unknown>;
