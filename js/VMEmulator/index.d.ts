import type { ProxyChannelStub } from '../../tests/helpers/ProxyChannelStub.js';

export interface IMatrixCtrlDevice {
    size: { rows: number; cols: number };
    setPower(enabled?: boolean): this;
    setShortCircuit(enabled?: boolean): this;
    setCellNoPower(target: number, enabled?: boolean): this;
    setNoPowerTargets(targets?: number[]): this;
    setCellShortCircuit(target: number, enabled?: boolean): this;
    setShortTargets(targets?: number[]): this;
    setKeyLeakOnGnd(enabled?: boolean): this;
    setKeyStuckOnOff(enabled?: boolean): this;
    isCellShorted(target: number): boolean;
    isCellPowered(target: number): boolean;
    seedDefaultHardware(opts?: Record<string, unknown>): void;
    simulate(opts?: Record<string, unknown>): unknown;
    getState(): Record<string, unknown>;
    cleanup(): void;
    reset(): void;
}

export declare class SpiralSection implements IMatrixCtrlDevice {
    size: { rows: number; cols: number };
    constructor(params: { proxy: ProxyChannelStub; channels: Record<string, unknown>; size?: { rows: number; cols: number } });
    setPower(enabled?: boolean): this;
    setShortCircuit(enabled?: boolean): this;
    setCellNoPower(target: number, enabled?: boolean): this;
    setNoPowerTargets(targets?: number[]): this;
    setCellShortCircuit(target: number, enabled?: boolean): this;
    setShortTargets(targets?: number[]): this;
    setKeyLeakOnGnd(enabled?: boolean): this;
    setKeyStuckOnOff(enabled?: boolean): this;
    isCellShorted(target: number): boolean;
    isCellPowered(target: number): boolean;
    seedDefaultHardware(opts?: Record<string, unknown>): void;
    simulate(opts?: Record<string, unknown>): unknown;
    getState(): Record<string, unknown>;
    cleanup(): void;
    reset(): void;
}

export declare class CellSection implements IMatrixCtrlDevice {
    size: { rows: number; cols: number };
    constructor(params: {
        proxy: ProxyChannelStub;
        channels: Record<string, unknown>;
        size?: { rows: number; cols: number };
        advOpts?: Record<string, unknown>;
    });
    IndexToPos(index: number): { row: number; col: number };
    PosToIndex(row: number, col: number): number;
    setPower(enabled?: boolean): this;
    setShortCircuit(enabled?: boolean): this;
    setCellNoPower(target: number, enabled?: boolean): this;
    setNoPowerTargets(targets?: number[]): this;
    setCellShortCircuit(target: number, enabled?: boolean): this;
    setShortTargets(targets?: number[]): this;
    setKeyLeakOnGnd(enabled?: boolean): this;
    setKeyStuckOnOff(enabled?: boolean): this;
    setAutoUnlockDoor(enabled?: boolean): this;
    setTimings(opts?: { unlockDelayMs?: number; autoCloseAfterMs?: number | null }): this;
    openCell(index: number, opts?: { emit?: boolean }): void;
    closeCell(index: number, opts?: { emit?: boolean }): void;
    isCellShorted(target: number): boolean;
    isCellPowered(target: number): boolean;
    seedDefaultHardware(opts?: Record<string, unknown>): void;
    simulate(opts?: Record<string, unknown>): unknown;
    getState(): Record<string, unknown>;
    cleanup(): void;
    reset(): void;
}

export declare class DeviceEmulator {
    flags: Record<string, unknown>;
    spiralSection?: SpiralSection;
    cellSection?: CellSection;
    readonly matrixDevice: IMatrixCtrlDevice | null;
    constructor(params: {
        ProxyCh: ProxyChannelStub;
        channels: Record<string, unknown>;
        size?: { rows: number; cols: number };
        advOpts?: Record<string, unknown>;
    });
    seedDefaults(overrides?: Record<string, unknown>): this;
    configure(patch?: Record<string, unknown>): this;
    attachSectionSimulation(opts?: Record<string, unknown>): this;
    cleanup(): void;
}
